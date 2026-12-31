import * as THREE from "three";
import jsPDF from "jspdf";
import {
  DisplayUnit,
  RawSize3D,
  SourceScale,
  formatLength,
  formatWxHxD,
} from "./threeUnits";

export type OrthoViewId = "top" | "front" | "left" | "right";
export type OrthoLayoutMode = "combined2x2" | "separate4";

const BVKT_SHEET_SCALE = 1.5;

function getOrthoRenderResolution(renderer: THREE.WebGLRenderer): {
  renderW: number;
  renderH: number;
} {
  const maxGl = renderer.capabilities?.maxTextureSize || 4096;
  const renderW = Math.min(2040, maxGl);
  const renderH = Math.min(1250, Math.round((renderW * 1250) / 2040));
  return { renderW, renderH };
}

function createSupersampledSheetCanvas(
  logicalW: number,
  logicalH: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(logicalW * BVKT_SHEET_SCALE);
  canvas.height = Math.round(logicalH * BVKT_SHEET_SCALE);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(BVKT_SHEET_SCALE, BVKT_SHEET_SCALE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

export interface GeneratedOrthoSheet {
  id: string;
  title: string;
  dataUrl: string;
  itemName: string;
  sizeText: string;
  sheetCode: string;
}

export interface OrthoExportResult {
  individualSheets: GeneratedOrthoSheet[];
  combinedSheet: GeneratedOrthoSheet;
  rawSize: RawSize3D;
  minY: number;
}

export interface OrthoExportTargetItem {
  id: string;
  name: string;
  /** Empty / undefined means entire modelRoot; non-empty isolates only these meshes */
  targetMeshes?: THREE.Mesh[];
  /** Optional attached production specification summary (material, finish, qty, note) */
  productionSpec?: string;
}

export interface OrthoBatchPdfOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  activeCamera: THREE.Camera;
  modelRoot: THREE.Group;
  allModelMeshes: THREE.Mesh[];
  helperObjectsToHide: THREE.Object3D[];
  modelName: string;
  sourceScale: SourceScale;
  displayUnit: DisplayUnit;
  targets: OrthoExportTargetItem[];
  layoutMode: OrthoLayoutMode;
  includeSummaryCover?: boolean;
}

export interface OrthoBatchResult {
  sheets: GeneratedOrthoSheet[];
  summaryCoverDataUrl: string | null;
  summaryCoverDataUrls?: string[];
}

interface OrthoViewSpec {
  id: OrthoViewId;
  code: string;
  titleVi: string;
  titleEn: string;
  horizLabel: string;
  vertLabel: string;
  showGroundLine: boolean;
  getSpan: (size: THREE.Vector3) => { spanH: number; spanV: number };
  configureCamera: (
    cam: THREE.OrthographicCamera,
    box: THREE.Box3,
    center: THREE.Vector3,
    maxDim: number
  ) => void;
}

const ORTHO_VIEWS: OrthoViewSpec[] = [
  {
    id: "top",
    code: "01",
    titleVi: "Mặt bằng",
    titleEn: "TOP PLAN",
    horizLabel: "W",
    vertLabel: "D",
    showGroundLine: false,
    getSpan: (size) => ({ spanH: size.x, spanV: size.z }),
    configureCamera: (cam, box, center, maxDim) => {
      cam.up.set(0, 0, -1);
      cam.position.set(center.x, box.max.y + maxDim * 2.5, center.z);
      cam.lookAt(center);
    },
  },
  {
    id: "front",
    code: "02",
    titleVi: "Mặt đứng chính",
    titleEn: "FRONT ELEVATION",
    horizLabel: "W",
    vertLabel: "H",
    showGroundLine: true,
    getSpan: (size) => ({ spanH: size.x, spanV: size.y }),
    configureCamera: (cam, box, center, maxDim) => {
      cam.up.set(0, 1, 0);
      cam.position.set(center.x, center.y, box.max.z + maxDim * 2.5);
      cam.lookAt(center);
    },
  },
  {
    id: "left",
    code: "03",
    titleVi: "Mặt bên trái",
    titleEn: "LEFT ELEVATION",
    horizLabel: "D",
    vertLabel: "H",
    showGroundLine: true,
    getSpan: (size) => ({ spanH: size.z, spanV: size.y }),
    configureCamera: (cam, box, center, maxDim) => {
      cam.up.set(0, 1, 0);
      cam.position.set(box.min.x - maxDim * 2.5, center.y, center.z);
      cam.lookAt(center);
    },
  },
  {
    id: "right",
    code: "04",
    titleVi: "Mặt bên phải",
    titleEn: "RIGHT ELEVATION",
    horizLabel: "D",
    vertLabel: "H",
    showGroundLine: true,
    getSpan: (size) => ({ spanH: size.z, spanV: size.y }),
    configureCamera: (cam, box, center, maxDim) => {
      cam.up.set(0, 1, 0);
      cam.position.set(box.max.x + maxDim * 2.5, center.y, center.z);
      cam.lookAt(center);
    },
  },
];

interface RenderedOrthoPanel {
  spec: OrthoViewSpec;
  canvas: HTMLCanvasElement;
  spanH: number;
  spanV: number;
  frustumW: number;
  frustumH: number;
}

function drawArchitecturalArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.38);
  ctx.lineTo(-size, size * 0.38);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHorizontalDimension(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  modelEdgeY: number,
  dimY: number,
  label: string,
  fontSize: number
) {
  const dir = dimY < modelEdgeY ? -1 : 1;
  const gap = 8;
  const overshoot = 7;

  ctx.save();
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x1, modelEdgeY + dir * gap);
  ctx.lineTo(x1, dimY + dir * overshoot);
  ctx.moveTo(x2, modelEdgeY + dir * gap);
  ctx.lineTo(x2, dimY + dir * overshoot);
  ctx.stroke();

  ctx.strokeStyle = "#1d4ed8";
  ctx.fillStyle = "#1d4ed8";
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(x1, dimY);
  ctx.lineTo(x2, dimY);
  ctx.stroke();

  const arrowSize = Math.max(8, fontSize * 0.65);
  drawArchitecturalArrow(ctx, x1, dimY, Math.PI, arrowSize);
  drawArchitecturalArrow(ctx, x2, dimY, 0, arrowSize);

  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  const textW = ctx.measureText(label).width;
  const padX = 10;
  const boxH = fontSize + 10;
  const midX = (x1 + x2) / 2;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(midX - textW / 2 - padX, dimY - boxH / 2, textW + padX * 2, boxH);
  ctx.strokeStyle = "#bfdbfe";
  ctx.lineWidth = 1;
  ctx.strokeRect(midX - textW / 2 - padX, dimY - boxH / 2, textW + padX * 2, boxH);

  ctx.fillStyle = "#1e3a8a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, midX, dimY + 0.5);
  ctx.restore();
}

function drawVerticalDimension(
  ctx: CanvasRenderingContext2D,
  y1: number,
  y2: number,
  modelEdgeX: number,
  dimX: number,
  label: string,
  fontSize: number
) {
  const dir = dimX < modelEdgeX ? -1 : 1;
  const gap = 8;
  const overshoot = 7;

  ctx.save();
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(modelEdgeX + dir * gap, y1);
  ctx.lineTo(dimX + dir * overshoot, y1);
  ctx.moveTo(modelEdgeX + dir * gap, y2);
  ctx.lineTo(dimX + dir * overshoot, y2);
  ctx.stroke();

  ctx.strokeStyle = "#1d4ed8";
  ctx.fillStyle = "#1d4ed8";
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(dimX, y1);
  ctx.lineTo(dimX, y2);
  ctx.stroke();

  const arrowSize = Math.max(8, fontSize * 0.65);
  drawArchitecturalArrow(ctx, dimX, y1, -Math.PI / 2, arrowSize);
  drawArchitecturalArrow(ctx, dimX, y2, Math.PI / 2, arrowSize);

  const midY = (y1 + y2) / 2;
  ctx.translate(dimX, midY);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  const textW = ctx.measureText(label).width;
  const padX = 10;
  const boxH = fontSize + 10;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-textW / 2 - padX, -boxH / 2, textW + padX * 2, boxH);
  ctx.strokeStyle = "#bfdbfe";
  ctx.lineWidth = 1;
  ctx.strokeRect(-textW / 2 - padX, -boxH / 2, textW + padX * 2, boxH);

  ctx.fillStyle = "#1e3a8a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, 0.5);
  ctx.restore();
}

function drawDraftingGrid(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  step: number
) {
  ctx.save();
  ctx.strokeStyle = "#f1f5f9";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = x + step; gx < x + w; gx += step) {
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
  }
  for (let gy = y + step; gy < y + h; gy += step) {
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
  }
  ctx.stroke();
  ctx.restore();
}

function drawViewPanel(
  ctx: CanvasRenderingContext2D,
  panel: RenderedOrthoPanel,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit,
  compact: boolean
) {
  const { spec, canvas, spanH, spanV, frustumW, frustumH } = panel;
  const headerH = compact ? 38 : 48;
  const dimMarginBottom = compact ? 52 : 66;
  const dimMarginRight = compact ? 56 : 74;
  const dimMarginLeft = compact ? 22 : 34;
  const dimMarginTop = compact ? 16 : 24;

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  drawDraftingGrid(ctx, boxX, boxY + headerH, boxW, boxH - headerH, compact ? 32 : 44);

  // Header strip inside panel
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(boxX, boxY, boxW, headerH);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(boxX, boxY + headerH);
  ctx.lineTo(boxX + boxW, boxY + headerH);
  ctx.stroke();

  const badgeW = compact ? 30 : 36;
  const badgeH = compact ? 22 : 26;
  const badgeX = boxX + 12;
  const badgeY = boxY + (headerH - badgeH) / 2;
  ctx.fillStyle = "#1e3a8a";
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${compact ? 12 : 14}px ui-monospace, SFMono-Regular, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(spec.code, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

  ctx.fillStyle = "#0f172a";
  ctx.font = `700 ${compact ? 14 : 17}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(spec.titleVi.toUpperCase(), badgeX + badgeW + 10, boxY + headerH / 2 + 0.5);

  const titleViWidth = ctx.measureText(spec.titleVi.toUpperCase()).width;
  ctx.fillStyle = "#64748b";
  ctx.font = `500 ${compact ? 11 : 13}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillText(
    `(${spec.titleEn})`,
    badgeX + badgeW + 18 + titleViWidth,
    boxY + headerH / 2 + 0.5
  );

  // Exact target rect for rendered orthographic image
  const availX = boxX + dimMarginLeft;
  const availY = boxY + headerH + dimMarginTop;
  const availW = boxW - dimMarginLeft - dimMarginRight;
  const availH = boxH - headerH - dimMarginTop - dimMarginBottom;

  const srcAspect = canvas.width / canvas.height;
  const availAspect = availW / availH;
  let drawW = availW;
  let drawH = availH;
  if (srcAspect > availAspect) {
    drawH = availW / srcAspect;
  } else {
    drawW = availH * srcAspect;
  }
  const drawX = availX + (availW - drawW) / 2;
  const drawY = availY + (availH - drawH) / 2;

  ctx.drawImage(canvas, drawX, drawY, drawW, drawH);

  // Exact pixel bounding box of the isolated 3D object inside the drawn image
  const modelPxW = (spanH / frustumW) * drawW;
  const modelPxH = (spanV / frustumH) * drawH;
  const modelLeft = drawX + (drawW - modelPxW) / 2;
  const modelRight = modelLeft + modelPxW;
  const modelTop = drawY + (drawH - modelPxH) / 2;
  const modelBottom = modelTop + modelPxH;

  // Exact horizontal & vertical CAD dimension lines
  const horizStr = `${spec.horizLabel} = ${formatLength(spanH, sourceScale, displayUnit)}`;
  const vertStr = `${spec.vertLabel} = ${formatLength(spanV, sourceScale, displayUnit)}`;
  const fontSize = compact ? 13 : 16;

  const dimLineY = Math.min(boxY + boxH - (compact ? 22 : 28), modelBottom + (compact ? 28 : 36));
  const dimLineX = Math.min(boxX + boxW - (compact ? 24 : 32), modelRight + (compact ? 30 : 38));

  drawHorizontalDimension(ctx, modelLeft, modelRight, modelBottom, dimLineY, horizStr, fontSize);
  drawVerticalDimension(ctx, modelTop, modelBottom, modelRight, dimLineX, vertStr, fontSize);

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.25;
  ctx.strokeRect(boxX, boxY, boxW, boxH);
  ctx.restore();
}

/**
 * Wraps text cleanly across multiple lines within `maxWidth` using the active canvas font.
 * Respects explicit newlines and breaks overly long unbroken tokens by character so text
 * NEVER overflows cell borders or gets silently truncated with ellipses.
 */
function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const safeMaxW = Math.max(24, maxWidth);
  const rawParagraphs = (text || "").replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (rawParagraphs.length > 1) lines.push("");
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = "";

    const pushLongToken = (token: string) => {
      let chunk = "";
      for (const ch of token) {
        const test = chunk + ch;
        if (chunk && ctx.measureText(test).width > safeMaxW) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = test;
        }
      }
      currentLine = chunk;
    };

    for (const word of words) {
      if (!currentLine) {
        if (ctx.measureText(word).width <= safeMaxW) {
          currentLine = word;
        } else {
          pushLongToken(word);
        }
      } else {
        const candidate = `${currentLine} ${word}`;
        if (ctx.measureText(candidate).width <= safeMaxW) {
          currentLine = candidate;
        } else {
          lines.push(currentLine);
          if (ctx.measureText(word).width <= safeMaxW) {
            currentLine = word;
          } else {
            pushLongToken(word);
          }
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines.length > 0 ? lines : [""];
}

function drawWrappedTitleCell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  footerH: number,
  maxW: number,
  label: string,
  value: string,
  mono = false
) {
  const padX = 14;
  const innerW = Math.max(40, maxW - padX * 2);
  const fontFamily = mono
    ? "ui-monospace, SFMono-Regular, Menlo, monospace"
    : "system-ui, -apple-system, sans-serif";

  // Top label (auto-shrink slightly if needed so label never collides with adjacent column)
  ctx.fillStyle = "#64748b";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const upperLabel = label.toUpperCase();
  let labelFontSize = 11;
  ctx.font = `600 ${labelFontSize}px system-ui, -apple-system, sans-serif`;
  while (labelFontSize > 8.5 && ctx.measureText(upperLabel).width > innerW) {
    labelFontSize -= 0.5;
    ctx.font = `600 ${labelFontSize}px system-ui, -apple-system, sans-serif`;
  }
  ctx.fillText(upperLabel, cx + padX, y + 15);

  // Value: try 1-line at 15px -> 13px, otherwise wrap cleanly across 2-3 lines inside the cell
  ctx.fillStyle = "#0f172a";
  const cleanVal = (value || "").trim();
  const singleSizes = [15, 13.5];
  for (const size of singleSizes) {
    ctx.font = `700 ${size}px ${fontFamily}`;
    if (ctx.measureText(cleanVal).width <= innerW) {
      ctx.fillText(cleanVal, cx + padX, y + footerH - 20);
      return;
    }
  }

  // Multi-line fit inside remaining footer height (~40px)
  let fontSize = 12.5;
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  let lines = wrapCanvasText(ctx, cleanVal, innerW);
  if (lines.length > 2) {
    fontSize = 11;
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    lines = wrapCanvasText(ctx, cleanVal, innerW);
  }
  if (lines.length > 3) {
    fontSize = 9.5;
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    lines = wrapCanvasText(ctx, cleanVal, innerW);
  }

  const lineH = fontSize + 3.5;
  const availTop = y + 25;
  const availH = footerH - 29;
  const totalTextH = lines.length * lineH;
  const startY = availTop + Math.max(0, (availH - totalTextH) / 2) + lineH / 2;

  lines.forEach((line, idx) => {
    ctx.fillText(line, cx + padX, startY + idx * lineH);
  });
}

function drawTitleBlock(
  ctx: CanvasRenderingContext2D,
  sheetW: number,
  sheetH: number,
  margin: number,
  footerH: number,
  modelName: string,
  itemName: string,
  sheetTitle: string,
  sheetCode: string,
  overallRawSize: RawSize3D,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit
) {
  const y = sheetH - margin - footerH;
  const w = sheetW - margin * 2;
  const dateStr = new Date().toLocaleDateString("vi-VN");
  const overallStr = formatWxHxD(overallRawSize, sourceScale, displayUnit);

  ctx.save();
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(margin, y, w, footerH);
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin, y, w, footerH);

  const col1W = Math.round(w * 0.34);
  const col2W = Math.round(w * 0.28);
  const col3W = Math.round(w * 0.22);
  const x1 = margin + col1W;
  const x2 = x1 + col2W;
  const x3 = x2 + col3W;

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x1, y + footerH);
  ctx.moveTo(x2, y);
  ctx.lineTo(x2, y + footerH);
  ctx.moveTo(x3, y);
  ctx.lineTo(x3, y + footerH);
  ctx.stroke();

  drawWrappedTitleCell(ctx, margin, y, footerH, col1W, `Hạng mục · ${sheetTitle}`, itemName);
  drawWrappedTitleCell(ctx, x1, y, footerH, col2W, "Kích thước phủ bì (W × H × D)", overallStr, true);
  drawWrappedTitleCell(ctx, x2, y, footerH, col3W, "Mô hình 3D gốc", modelName || "Booth 3D");
  drawWrappedTitleCell(
    ctx,
    x3,
    y,
    footerH,
    w - col1W - col2W - col3W,
    `Mã bản vẽ · Đơn vị: ${displayUnit}`,
    `${sheetCode} · ${dateStr}`,
    true
  );
  ctx.restore();
}

interface ProductionSpecLayout {
  lines: string[];
  fontSize: number;
  lineH: number;
  stripH: number;
  badgeW: number;
}

function measureProductionSpecStrip(
  ctx: CanvasRenderingContext2D,
  sheetW: number,
  margin: number,
  specText: string
): ProductionSpecLayout {
  const w = sheetW - margin * 2;
  const badgeW = 156;
  const maxTextW = Math.max(120, w - badgeW - 28);

  let fontSize = 13;
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  let lines = wrapCanvasText(ctx, specText, maxTextW);
  if (lines.length > 3) {
    fontSize = 12;
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    lines = wrapCanvasText(ctx, specText, maxTextW);
  }
  if (lines.length > 5) {
    fontSize = 11;
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    lines = wrapCanvasText(ctx, specText, maxTextW);
  }
  ctx.restore();

  const lineH = fontSize + 5;
  const stripH = Math.max(36, lines.length * lineH + 14);
  return { lines, fontSize, lineH, stripH, badgeW };
}

function drawProductionSpecStrip(
  ctx: CanvasRenderingContext2D,
  sheetW: number,
  y: number,
  margin: number,
  layout: ProductionSpecLayout
) {
  const w = sheetW - margin * 2;
  const { lines, fontSize, lineH, stripH, badgeW } = layout;

  ctx.save();
  ctx.fillStyle = "#ecfdf5";
  ctx.fillRect(margin, y, w, stripH);
  ctx.fillStyle = "#047857";
  ctx.fillRect(margin, y, badgeW, stripH);

  ctx.strokeStyle = "#047857";
  ctx.lineWidth = 1.25;
  ctx.strokeRect(margin, y, w, stripH);

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 12px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("QUY CÁCH SẢN XUẤT", margin + badgeW / 2, y + stripH / 2 + 0.5);

  ctx.fillStyle = "#064e3b";
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const totalTextH = lines.length * lineH;
  const startY = y + (stripH - totalTextH) / 2 + lineH / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, margin + badgeW + 14, startY + idx * lineH);
  });
  ctx.restore();
}

interface SummaryCoverRow {
  sheetCode: string;
  itemName: string;
  viewDesc: string;
  specText?: string;
  sizeText: string;
}

const DEFAULT_COVER_FOOTER_NOTE =
  "Ghi chú: Toàn bộ kích thước được trích xuất trực tiếp từ phép chiếu thẳng góc (Orthographic Projection) không biến dạng phối cảnh.";

/**
 * Generates one or more A4 Landscape Vietnamese Technical Drawing Summary / Cover Sheets (Mục lục BVKT)
 * rendered on high-DPI Canvas with full multi-line word wrapping and automatic pagination so
 * production specifications, item names, and notes are NEVER truncated.
 */
function renderSummaryCoverSheets(
  projectTitle: string,
  overallRawSize: RawSize3D,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit,
  rows: SummaryCoverRow[],
  customFooterNote?: string
): string[] {
  const sheetW = 1920;
  const sheetH = 1356;
  const margin = 44;
  const innerX = margin + 32;
  const innerW = sheetW - (margin + 32) * 2;
  const headerY = margin + 32;
  const headerH = 136;
  const tableTop = headerY + headerH + 38;
  const tblY = tableTop + 26;
  const headerRowH = 44;

  const hasAnySpec = rows.some((r) => r.specText && r.specText.trim().length > 0);
  // Give QUY CÁCH SẢN XUẤT generous width (51%) so multi-line specs stay concise & crisp
  const colW = hasAnySpec
    ? [
        Math.round(innerW * 0.08), // STT
        Math.round(innerW * 0.22), // Hạng mục / Khối group
        Math.round(innerW * 0.51), // Quy cách sản xuất
        innerW -
          Math.round(innerW * 0.08) -
          Math.round(innerW * 0.22) -
          Math.round(innerW * 0.51), // Kích thước phủ bì
      ]
    : [
        Math.round(innerW * 0.09),
        Math.round(innerW * 0.34),
        Math.round(innerW * 0.35),
        innerW -
          Math.round(innerW * 0.09) -
          Math.round(innerW * 0.34) -
          Math.round(innerW * 0.35),
      ];

  const colHeaders = [
    "STT",
    "HẠNG MỤC / KHỐI GROUP",
    hasAnySpec ? "QUY CÁCH SẢN XUẤT" : "NỘI DUNG TRANG",
    `KÍCH THƯỚC (${displayUnit})`,
  ];

  const cellFonts = [
    "700 14px ui-monospace, SFMono-Regular, monospace",
    "600 14px system-ui, -apple-system, sans-serif",
    "400 13.5px system-ui, -apple-system, sans-serif",
    "700 14px ui-monospace, SFMono-Regular, monospace",
  ];
  const cellColors = ["#1d4ed8", "#1e293b", "#334155", "#0f172a"];
  const lineH = 20;
  const padX = 14;
  const padY = 12;

  // Use a scratch measurement context to pre-wrap every row & paginate accurately
  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d")!;

  const footerText =
    customFooterNote && customFooterNote.trim().length > 0
      ? customFooterNote.trim()
      : DEFAULT_COVER_FOOTER_NOTE;
  const isCustomFooter = Boolean(customFooterNote && customFooterNote.trim().length > 0);
  const footerFont = isCustomFooter
    ? "600 13px system-ui, -apple-system, sans-serif"
    : "500 12.5px system-ui, -apple-system, sans-serif";
  mCtx.font = footerFont;
  const footerLines = wrapCanvasText(mCtx, footerText, innerW);
  const footerLineH = 18;
  const footerBlockH = footerLines.length * footerLineH;
  const maxTableBottomY = sheetH - margin - 26 - footerBlockH - 18;
  const maxBodyH = Math.max(200, maxTableBottomY - (tblY + headerRowH));

  interface MeasuredCoverRow {
    wrappedCells: string[][];
    rowH: number;
  }

  const measuredRows: MeasuredCoverRow[] = rows.map((r, rowIdx) => {
    const rawCells = [
      String(rowIdx + 1),
      r.itemName,
      r.specText && r.specText.trim() ? r.specText.trim() : r.viewDesc,
      r.sizeText,
    ];
    let maxLines = 1;
    const wrappedCells = rawCells.map((val, idx) => {
      mCtx.font = cellFonts[idx];
      const wrapped = wrapCanvasText(mCtx, val, colW[idx] - padX * 2);
      if (wrapped.length > maxLines) maxLines = wrapped.length;
      return wrapped;
    });
    const rowH = Math.max(42, maxLines * lineH + padY * 2);
    return { wrappedCells, rowH };
  });

  // Paginate measured rows across 1+ cover sheets so NO row is ever dropped
  const pagesRows: MeasuredCoverRow[][] = [];
  let currentPage: MeasuredCoverRow[] = [];
  let currentY = 0;

  for (const mRow of measuredRows) {
    if (currentPage.length > 0 && currentY + mRow.rowH > maxBodyH) {
      pagesRows.push(currentPage);
      currentPage = [];
      currentY = 0;
    }
    currentPage.push(mRow);
    currentY += mRow.rowH;
  }
  if (currentPage.length > 0 || pagesRows.length === 0) {
    pagesRows.push(currentPage);
  }

  const totalCoverPages = pagesRows.length;
  const dateStr = new Date().toLocaleDateString("vi-VN");
  const overallStr = formatWxHxD(overallRawSize, sourceScale, displayUnit);
  const titleText = projectTitle || "Bản Vẽ Kỹ Thuật Gian Hàng 3D";

  return pagesRows.map((pageRows, pageIdx) => {
    const { canvas, ctx } = createSupersampledSheetCanvas(sheetW, sheetH);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sheetW, sheetH);

    // Outer blueprint border
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(margin, margin, sheetW - margin * 2, sheetH - margin * 2);

    // Header band
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(innerX, headerY, innerW, headerH);

    ctx.fillStyle = "#93c5fd";
    ctx.font = "700 15px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "TECHNICAL DRAWING PACKAGE · HỒ SƠ BẢN VẼ KỸ THUẬT (BVKT)",
      innerX + 32,
      headerY + 36
    );

    // Right-side summary badge in header
    ctx.textAlign = "right";
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 14px ui-monospace, SFMono-Regular, monospace";
    const rightMetaTop = `PHỦ BÌ TỔNG: ${overallStr}`;
    const rightMetaBottom = `ĐƠN VỊ: ${displayUnit.toUpperCase()}  ·  SỐ BẢN VẼ: ${rows.length}  ·  NGÀY XUẤT: ${dateStr}`;
    ctx.fillText(rightMetaTop, innerX + innerW - 32, headerY + 52);
    const rightMetaTopW = ctx.measureText(rightMetaTop).width;
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 13px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText(rightMetaBottom, innerX + innerW - 32, headerY + 90);
    const rightMetaBottomW = ctx.measureText(rightMetaBottom).width;

    // Project title (auto-scale / wrap cleanly, never truncate)
    const maxTitleW = Math.max(320, innerW - Math.max(rightMetaTopW, rightMetaBottomW) - 96);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    let titleFontSize = 34;
    ctx.font = `800 ${titleFontSize}px system-ui, -apple-system, sans-serif`;
    while (titleFontSize > 22 && ctx.measureText(titleText).width > maxTitleW) {
      titleFontSize -= 2;
      ctx.font = `800 ${titleFontSize}px system-ui, -apple-system, sans-serif`;
    }
    const titleLines = wrapCanvasText(ctx, titleText, maxTitleW);
    if (titleLines.length === 1) {
      ctx.fillText(titleLines[0], innerX + 32, headerY + 86);
    } else {
      const compactSize = Math.min(titleFontSize, 22);
      ctx.font = `800 ${compactSize}px system-ui, -apple-system, sans-serif`;
      const wrappedTitle = wrapCanvasText(ctx, titleText, maxTitleW);
      const tLineH = compactSize + 4;
      const startY = headerY + 64 + (54 - wrappedTitle.length * tLineH) / 2 + tLineH / 2;
      wrappedTitle.forEach((line, lIdx) => {
        ctx.fillText(line, innerX + 32, startY + lIdx * tLineH);
      });
    }

    // Table Title
    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pageSuffix =
      totalCoverPages > 1 ? `  (TRANG ${pageIdx + 1}/${totalCoverPages})` : "";
    ctx.fillText(
      `DANH MỤC BẢN VẼ & BẢNG TỔNG HỢP KÍCH THƯỚC${pageSuffix}`,
      innerX,
      tableTop
    );

    // Table Header
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(innerX, tblY, innerW, headerRowH);
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1.25;
    ctx.strokeRect(innerX, tblY, innerW, headerRowH);

    let cx = innerX;
    ctx.fillStyle = "#334155";
    ctx.font = "700 13px system-ui, -apple-system, sans-serif";
    colHeaders.forEach((h, idx) => {
      ctx.fillText(h, cx + padX, tblY + headerRowH / 2 + 0.5);
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(cx, tblY);
        ctx.lineTo(cx, tblY + headerRowH);
        ctx.stroke();
      }
      cx += colW[idx];
    });

    // Dynamic-height rows with full multi-line text
    let ry = tblY + headerRowH;
    pageRows.forEach((mRow, i) => {
      const { wrappedCells, rowH } = mRow;

      ctx.fillStyle = i % 2 === 0 ? "#ffffff" : "#f8fafc";
      ctx.fillRect(innerX, ry, innerW, rowH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(innerX, ry, innerW, rowH);

      let cellX = innerX;
      wrappedCells.forEach((lines, idx) => {
        if (idx > 0) {
          ctx.beginPath();
          ctx.moveTo(cellX, ry);
          ctx.lineTo(cellX, ry + rowH);
          ctx.stroke();
        }
        ctx.fillStyle = cellColors[idx];
        ctx.font = cellFonts[idx];
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";

        const blockH = lines.length * lineH;
        const startY = ry + (rowH - blockH) / 2 + lineH / 2;
        lines.forEach((line, lIdx) => {
          ctx.fillText(line, cellX + padX, startY + lIdx * lineH);
        });
        cellX += colW[idx];
      });

      ry += rowH;
    });

    // Multi-line Footer note (never truncated)
    ctx.fillStyle = isCustomFooter ? "#334155" : "#64748b";
    ctx.font = footerFont;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const footStartY = sheetH - margin - 22 - (footerLines.length - 1) * footerLineH;
    footerLines.forEach((line, lIdx) => {
      ctx.fillText(line, innerX, footStartY + lIdx * footerLineH);
    });

    return canvas.toDataURL("image/png");
  });
}

export interface GenerateOrthoDrawingsInput {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  activeCamera: THREE.Camera;
  modelRoot: THREE.Group;
  allModelMeshes?: THREE.Mesh[];
  targetMeshes?: THREE.Mesh[];
  itemName?: string;
  productionSpec?: string;
  sheetCodePrefix?: string;
  helperObjectsToHide: THREE.Object3D[];
  modelName: string;
  overallRawSize?: RawSize3D;
  sourceScale: SourceScale;
  displayUnit: DisplayUnit;
}

/**
 * Synchronously captures 4 true Orthographic views (Top Plan, Front, Left, Right)
 * for either the full model or an isolated subset of selected meshes,
 * then composes 4 individual A4 landscape CAD sheets plus 1 combined 2x2 blueprint sheet.
 */
export function generateOrthographicTechnicalSheets(
  input: GenerateOrthoDrawingsInput
): OrthoExportResult {
  const {
    renderer,
    scene,
    activeCamera,
    modelRoot,
    allModelMeshes = [],
    targetMeshes,
    itemName,
    productionSpec,
    sheetCodePrefix = "KT-01",
    helperObjectsToHide,
    modelName,
    sourceScale,
    displayUnit,
  } = input;

  const isIsolated = Array.isArray(targetMeshes) && targetMeshes.length > 0;
  const effectiveItemName = itemName || (isIsolated ? "Khối chi tiết" : "Toàn bộ gian hàng");

  modelRoot.updateMatrixWorld(true);

  const box = new THREE.Box3();
  if (isIsolated) {
    targetMeshes.forEach((m) => box.expandByObject(m));
  } else {
    box.setFromObject(modelRoot);
  }

  if (box.isEmpty()) {
    throw new Error(`Không có hình học hợp lệ để xuất mặt chiếu cho "${effectiveItemName}".`);
  }

  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.05);
  const rawSize: RawSize3D = { x: size.x, y: size.y, z: size.z };
  const minY = Math.max(0, box.min.y);

  // Preserve viewer state
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevPixelRatio = renderer.getPixelRatio();
  const prevBackground = scene.background;
  const prevHelperVis = helperObjectsToHide.map((obj) => obj.visible);
  const prevMeshVis = isIsolated ? allModelMeshes.map((m) => m.visible) : [];

  const { renderW, renderH } = getOrthoRenderResolution(renderer);
  const renderAspect = renderW / renderH;
  const renderedPanels: RenderedOrthoPanel[] = [];

  try {
    helperObjectsToHide.forEach((obj) => {
      obj.visible = false;
    });

    if (isIsolated && allModelMeshes.length > 0) {
      const targetSet = new Set(targetMeshes);
      allModelMeshes.forEach((m) => {
        m.visible = targetSet.has(m);
      });
    }

    scene.background = new THREE.Color(0xffffff);
    renderer.setPixelRatio(1);
    renderer.setSize(renderW, renderH, false);

    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, maxDim * 20);

    for (const spec of ORTHO_VIEWS) {
      const { spanH, spanV } = spec.getSpan(size);
      const safeSpanH = Math.max(spanH, maxDim * 0.05);
      const safeSpanV = Math.max(spanV, maxDim * 0.05);

      const pad = 1.18;
      let frustumW: number;
      let frustumH: number;
      if (safeSpanH / safeSpanV > renderAspect) {
        frustumW = safeSpanH * pad;
        frustumH = frustumW / renderAspect;
      } else {
        frustumH = safeSpanV * pad;
        frustumW = frustumH * renderAspect;
      }

      orthoCam.left = -frustumW / 2;
      orthoCam.right = frustumW / 2;
      orthoCam.top = frustumH / 2;
      orthoCam.bottom = -frustumH / 2;
      orthoCam.near = Math.max(maxDim * 0.005, 0.005);
      orthoCam.far = maxDim * 12;
      spec.configureCamera(orthoCam, box, center, maxDim);
      orthoCam.updateProjectionMatrix();
      orthoCam.updateMatrixWorld(true);

      renderer.render(scene, orthoCam);

      const snapshot = document.createElement("canvas");
      snapshot.width = renderW;
      snapshot.height = renderH;
      const snapCtx = snapshot.getContext("2d");
      if (snapCtx) {
        snapCtx.imageSmoothingEnabled = true;
        snapCtx.imageSmoothingQuality = "high";
        snapCtx.fillStyle = "#ffffff";
        snapCtx.fillRect(0, 0, renderW, renderH);
        snapCtx.drawImage(renderer.domElement, 0, 0, renderW, renderH);
      }

      renderedPanels.push({
        spec,
        canvas: snapshot,
        spanH,
        spanV,
        frustumW,
        frustumH,
      });
    }
  } finally {
    if (isIsolated && allModelMeshes.length > 0) {
      allModelMeshes.forEach((m, idx) => {
        m.visible = prevMeshVis[idx];
      });
    }
    scene.background = prevBackground;
    helperObjectsToHide.forEach((obj, idx) => {
      obj.visible = prevHelperVis[idx];
    });
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    renderer.render(scene, activeCamera);
  }

  const sizeText = formatWxHxD(rawSize, sourceScale, displayUnit);

  const cleanSpec = (productionSpec || "").trim();
  const specGap = cleanSpec ? 10 : 0;

  // 1. Compose 4 individual full-size A4-landscape plates (1600 x 1130)
  const individualSheets: GeneratedOrthoSheet[] = renderedPanels.map((panel, idx) => {
    const sheetW = 1600;
    const sheetH = 1130;
    const margin = 28;
    const footerH = 66;
    const gap = 14;
    const code = `${sheetCodePrefix}.${idx + 1}`;

    const { canvas, ctx } = createSupersampledSheetCanvas(sheetW, sheetH);
    const specLayout = cleanSpec
      ? measureProductionSpecStrip(ctx, sheetW, margin, cleanSpec)
      : null;
    const specStripH = specLayout ? specLayout.stripH : 0;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sheetW, sheetH);
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 2;
    ctx.strokeRect(margin - 6, margin - 6, sheetW - (margin - 6) * 2, sheetH - (margin - 6) * 2);

    drawViewPanel(
      ctx,
      panel,
      margin,
      margin,
      sheetW - margin * 2,
      sheetH - margin * 2 - footerH - gap - specStripH - specGap,
      sourceScale,
      displayUnit,
      false
    );

    if (specLayout) {
      drawProductionSpecStrip(
        ctx,
        sheetW,
        sheetH - margin - footerH - specStripH - specGap,
        margin,
        specLayout
      );
    }

    drawTitleBlock(
      ctx,
      sheetW,
      sheetH,
      margin,
      footerH,
      modelName,
      effectiveItemName,
      `${panel.spec.titleVi} (${panel.spec.titleEn})`,
      code,
      rawSize,
      sourceScale,
      displayUnit
    );

    return {
      id: `${sheetCodePrefix}-${panel.spec.id}`,
      title: `BVKT — ${effectiveItemName} (${panel.spec.titleVi})`,
      dataUrl: canvas.toDataURL("image/png"),
      itemName: effectiveItemName,
      sizeText,
      sheetCode: code,
    };
  });

  // 2. Compose 1 combined 2x2 A4-landscape blueprint sheet (1920 x 1356)
  const combW = 1920;
  const combH = 1356;
  const combMargin = 28;
  const combFooterH = 66;
  const combGap = 16;

  const { canvas: combCanvas, ctx: combCtx } = createSupersampledSheetCanvas(combW, combH);
  const combSpecLayout = cleanSpec
    ? measureProductionSpecStrip(combCtx, combW, combMargin, cleanSpec)
    : null;
  const combSpecStripH = combSpecLayout ? combSpecLayout.stripH : 0;

  combCtx.fillStyle = "#ffffff";
  combCtx.fillRect(0, 0, combW, combH);
  combCtx.strokeStyle = "#1e293b";
  combCtx.lineWidth = 2;
  combCtx.strokeRect(
    combMargin - 6,
    combMargin - 6,
    combW - (combMargin - 6) * 2,
    combH - (combMargin - 6) * 2
  );

  const gridAreaW = combW - combMargin * 2;
  const gridAreaH = combH - combMargin * 2 - combFooterH - combGap - combSpecStripH - specGap;
  const cellW = (gridAreaW - combGap) / 2;
  const cellH = (gridAreaH - combGap) / 2;

  renderedPanels.forEach((panel, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cellX = combMargin + col * (cellW + combGap);
    const cellY = combMargin + row * (cellH + combGap);
    drawViewPanel(
      combCtx,
      panel,
      cellX,
      cellY,
      cellW,
      cellH,
      sourceScale,
      displayUnit,
      true
    );
  });

  if (combSpecLayout) {
    drawProductionSpecStrip(
      combCtx,
      combW,
      combH - combMargin - combFooterH - combSpecStripH - specGap,
      combMargin,
      combSpecLayout
    );
  }

  drawTitleBlock(
    combCtx,
    combW,
    combH,
    combMargin,
    combFooterH,
    modelName,
    effectiveItemName,
    "4 mặt chiếu thẳng góc (2×2)",
    sheetCodePrefix,
    rawSize,
    sourceScale,
    displayUnit
  );

  const combinedSheet: GeneratedOrthoSheet = {
    id: `${sheetCodePrefix}-combined`,
    title: `BVKT — ${effectiveItemName} (4 mặt chiếu)`,
    dataUrl: combCanvas.toDataURL("image/png"),
    itemName: effectiveItemName,
    sizeText,
    sheetCode: sheetCodePrefix,
  };

  return {
    individualSheets,
    combinedSheet,
    rawSize,
    minY,
  };
}

/**
 * Generates a batch of technical drawing sheets for the selected targets
 * (full booth and/or isolated individual parts or part clusters).
 */
export function generateOrthoBatchSheets(
  options: OrthoBatchPdfOptions
): OrthoBatchResult {
  const {
    renderer,
    scene,
    activeCamera,
    modelRoot,
    allModelMeshes,
    helperObjectsToHide,
    modelName,
    sourceScale,
    displayUnit,
    targets,
    layoutMode,
    includeSummaryCover = false,
  } = options;

  if (targets.length === 0) {
    throw new Error("Vui lòng chọn ít nhất một hạng mục (toàn bộ gian hàng hoặc khối chi tiết).");
  }

  modelRoot.updateMatrixWorld(true);
  const overallBox = new THREE.Box3().setFromObject(modelRoot);
  const overallSizeVec = overallBox.getSize(new THREE.Vector3());
  const overallRawSize: RawSize3D = {
    x: overallSizeVec.x,
    y: overallSizeVec.y,
    z: overallSizeVec.z,
  };

  const sheets: GeneratedOrthoSheet[] = [];
  const summaryRows: {
    sheetCode: string;
    itemName: string;
    viewDesc: string;
    specText?: string;
    sizeText: string;
  }[] = [];

  targets.forEach((target, idx) => {
    const code = `KT-${String(idx + 1).padStart(2, "0")}`;
    const res = generateOrthographicTechnicalSheets({
      renderer,
      scene,
      activeCamera,
      modelRoot,
      allModelMeshes,
      targetMeshes: target.targetMeshes,
      itemName: target.name,
      productionSpec: target.productionSpec,
      sheetCodePrefix: code,
      helperObjectsToHide,
      modelName,
      sourceScale,
      displayUnit,
    });

    if (layoutMode === "combined2x2") {
      sheets.push(res.combinedSheet);
      summaryRows.push({
        sheetCode: res.combinedSheet.sheetCode,
        itemName: target.name,
        viewDesc: "Mặt bằng + Mặt đứng + Trái/Phải",
        specText: target.productionSpec,
        sizeText: res.combinedSheet.sizeText,
      });
    } else {
      res.individualSheets.forEach((sheet, viewIdx) => {
        sheets.push(sheet);
        const viewName = ORTHO_VIEWS[viewIdx]?.titleVi ?? "Mặt chiếu";
        summaryRows.push({
          sheetCode: sheet.sheetCode,
          itemName: target.name,
          viewDesc: viewName,
          specText: target.productionSpec,
          sizeText: sheet.sizeText,
        });
      });
    }
  });

  const summaryCoverDataUrls = includeSummaryCover
    ? renderSummaryCoverSheets(
        modelName,
        overallRawSize,
        sourceScale,
        displayUnit,
        summaryRows
      )
    : [];
  const summaryCoverDataUrl = summaryCoverDataUrls[0] ?? null;

  return {
    sheets,
    summaryCoverDataUrl,
    summaryCoverDataUrls,
  };
}

/**
 * Lays out generated technical drawing sheets into a crisp multi-page A4 Landscape PDF BVKT file
 * and triggers browser download.
 */
export function exportOrthoBatchToPdf(
  batch: OrthoBatchResult,
  fileNameBase: string
): number {
  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth(); // 297mm
  const pageH = pdf.internal.pageSize.getHeight(); // 210mm
  const marginMm = 4;
  const usableW = pageW - marginMm * 2;
  const usableH = pageH - marginMm * 2;

  const allPages: string[] = [];
  if (batch.summaryCoverDataUrls && batch.summaryCoverDataUrls.length > 0) {
    allPages.push(...batch.summaryCoverDataUrls);
  } else if (batch.summaryCoverDataUrl) {
    allPages.push(batch.summaryCoverDataUrl);
  }
  batch.sheets.forEach((s) => allPages.push(s.dataUrl));

  allPages.forEach((imgData, idx) => {
    if (idx > 0) {
      pdf.addPage("a4", "landscape");
    }
    const props = pdf.getImageProperties(imgData);
    const ratio = props.width / props.height;
    let drawW = usableW;
    let drawH = drawW / ratio;
    if (drawH > usableH) {
      drawH = usableH;
      drawW = drawH * ratio;
    }
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;
    pdf.addImage(imgData, "PNG", x, y, drawW, drawH, undefined, "FAST");
  });

  const safeBase = (fileNameBase || "Booth_3D")
    .replace(/\.[^/.]+$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "_")
    .replace(/^_+|_+$/g, "");

  pdf.save(`${safeBase || "Booth_3D"}_BVKT.pdf`);
  return allPages.length;
}

// ============================================================================
// INTERACTIVE BVKT PREVIEW & DIRECT EDITOR ENGINE
// Captures 3D orthographic snapshots ONCE, then re-composes sheets in <10ms
// whenever the user edits titles, specs, rounded dimensions, layout, or notes.
// ============================================================================

export type BvktNoteColor = "red" | "blue" | "teal" | "slate";

export interface BvktCalloutNote {
  id: string;
  /** Target item id ("overall", group id, or part uuid) */
  targetId: string;
  /** "combined" for 2x2 sheet, or specific OrthoViewId for separate4 sheet */
  sheetScope: "combined" | OrthoViewId;
  /** Normalized 0..1 coordinates on the composed A4 canvas */
  x: number;
  y: number;
  text: string;
  color: BvktNoteColor;
}

export interface CapturedOrthoTarget {
  id: string;
  defaultName: string;
  rawSize: RawSize3D;
  minY: number;
  panels: RenderedOrthoPanel[];
}

export interface EditableBvktTargetItem {
  id: string;
  enabled: boolean;
  sheetCode: string;
  itemName: string;
  productionSpec: string;
  showSpecStrip: boolean;
  /** Optional workshop rounded overrides (empty string = auto from 3D rawSize) */
  overrideW: string;
  overrideH: string;
  overrideD: string;
  /** Which views to render in separate4 mode (or show/mask in combined2x2) */
  visibleViews: Record<OrthoViewId, boolean>;
}

export interface BvktEditorSettings {
  projectTitle: string;
  displayUnit: DisplayUnit;
  layoutMode: OrthoLayoutMode;
  includeCover: boolean;
  showGrid: boolean;
  showDimensions: boolean;
  dimFontScale: "sm" | "md" | "lg";
  coverFooterNote: string;
}

export interface BvktPreviewPage {
  id: string;
  kind: "cover" | "combined" | "single";
  targetId?: string;
  viewId?: OrthoViewId;
  sheetCode: string;
  title: string;
  subtitle: string;
  dataUrl: string;
}

/**
 * Captures the 4 true Orthographic WebGL canvases for every selected target ONCE.
 * Subsequent live edits in the BVKT Preview Editor only run fast 2D Canvas redraws.
 */
export function captureOrthoTargetsForPreview(options: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  activeCamera: THREE.Camera;
  modelRoot: THREE.Group;
  allModelMeshes: THREE.Mesh[];
  helperObjectsToHide: THREE.Object3D[];
  targets: OrthoExportTargetItem[];
}): { overallRawSize: RawSize3D; capturedTargets: CapturedOrthoTarget[] } {
  const {
    renderer,
    scene,
    activeCamera,
    modelRoot,
    allModelMeshes,
    helperObjectsToHide,
    targets,
  } = options;

  if (targets.length === 0) {
    throw new Error("Vui lòng chọn ít nhất một hạng mục để xem trước BVKT.");
  }

  modelRoot.updateMatrixWorld(true);
  const overallBox = new THREE.Box3().setFromObject(modelRoot);
  const overallVec = overallBox.getSize(new THREE.Vector3());
  const overallRawSize: RawSize3D = {
    x: overallVec.x,
    y: overallVec.y,
    z: overallVec.z,
  };

  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevPixelRatio = renderer.getPixelRatio();
  const prevBackground = scene.background;
  const prevHelperVis = helperObjectsToHide.map((obj) => obj.visible);
  const prevMeshVis = allModelMeshes.map((m) => m.visible);

  const { renderW, renderH } = getOrthoRenderResolution(renderer);
  const renderAspect = renderW / renderH;
  const capturedTargets: CapturedOrthoTarget[] = [];

  try {
    helperObjectsToHide.forEach((obj) => {
      obj.visible = false;
    });
    scene.background = new THREE.Color(0xffffff);
    renderer.setPixelRatio(1);
    renderer.setSize(renderW, renderH, false);

    for (const target of targets) {
      const isIsolated = Array.isArray(target.targetMeshes) && target.targetMeshes.length > 0;
      const box = new THREE.Box3();
      if (isIsolated && target.targetMeshes) {
        target.targetMeshes.forEach((m) => box.expandByObject(m));
      } else {
        box.setFromObject(modelRoot);
      }

      if (box.isEmpty()) continue;

      if (isIsolated && target.targetMeshes && allModelMeshes.length > 0) {
        const targetSet = new Set(target.targetMeshes);
        allModelMeshes.forEach((m) => {
          m.visible = targetSet.has(m);
        });
      } else {
        allModelMeshes.forEach((m, idx) => {
          m.visible = prevMeshVis[idx];
        });
      }

      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.05);
      const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, maxDim * 20);
      const renderedPanels: RenderedOrthoPanel[] = [];

      for (const spec of ORTHO_VIEWS) {
        const { spanH, spanV } = spec.getSpan(size);
        const safeSpanH = Math.max(spanH, maxDim * 0.05);
        const safeSpanV = Math.max(spanV, maxDim * 0.05);

        const pad = 1.18;
        let frustumW: number;
        let frustumH: number;
        if (safeSpanH / safeSpanV > renderAspect) {
          frustumW = safeSpanH * pad;
          frustumH = frustumW / renderAspect;
        } else {
          frustumH = safeSpanV * pad;
          frustumW = frustumH * renderAspect;
        }

        orthoCam.left = -frustumW / 2;
        orthoCam.right = frustumW / 2;
        orthoCam.top = frustumH / 2;
        orthoCam.bottom = -frustumH / 2;
        orthoCam.near = Math.max(maxDim * 0.005, 0.005);
        orthoCam.far = maxDim * 12;
        spec.configureCamera(orthoCam, box, center, maxDim);
        orthoCam.updateProjectionMatrix();
        orthoCam.updateMatrixWorld(true);

        renderer.render(scene, orthoCam);

        const snapshot = document.createElement("canvas");
        snapshot.width = renderW;
        snapshot.height = renderH;
        const snapCtx = snapshot.getContext("2d");
        if (snapCtx) {
          snapCtx.imageSmoothingEnabled = true;
          snapCtx.imageSmoothingQuality = "high";
          snapCtx.fillStyle = "#ffffff";
          snapCtx.fillRect(0, 0, renderW, renderH);
          snapCtx.drawImage(renderer.domElement, 0, 0, renderW, renderH);
        }

        renderedPanels.push({
          spec,
          canvas: snapshot,
          spanH,
          spanV,
          frustumW,
          frustumH,
        });
      }

      capturedTargets.push({
        id: target.id,
        defaultName: target.name,
        rawSize: { x: size.x, y: size.y, z: size.z },
        minY: Math.max(0, box.min.y),
        panels: renderedPanels,
      });
    }
  } finally {
    allModelMeshes.forEach((m, idx) => {
      m.visible = prevMeshVis[idx];
    });
    scene.background = prevBackground;
    helperObjectsToHide.forEach((obj, idx) => {
      obj.visible = prevHelperVis[idx];
    });
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    renderer.render(scene, activeCamera);
  }

  return { overallRawSize, capturedTargets };
}

function getEffectiveItemDimStrings(
  item: EditableBvktTargetItem,
  rawSize: RawSize3D,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit
): { wStr: string; hStr: string; dStr: string; combined: string } {
  const autoW = formatLength(rawSize.x, sourceScale, displayUnit);
  const autoH = formatLength(rawSize.y, sourceScale, displayUnit);
  const autoD = formatLength(rawSize.z, sourceScale, displayUnit);

  const norm = (override: string, fallback: string) => {
    const trimmed = override.trim();
    if (!trimmed) return fallback;
    return /[a-zA-Z]/.test(trimmed) ? trimmed : `${trimmed} ${displayUnit}`;
  };

  const wStr = norm(item.overrideW, autoW);
  const hStr = norm(item.overrideH, autoH);
  const dStr = norm(item.overrideD, autoD);

  const stripUnit = (s: string) => s.replace(/\s*(mm|cm|m)$/i, "").trim();
  const combined =
    item.overrideW.trim() || item.overrideH.trim() || item.overrideD.trim()
      ? `${stripUnit(wStr)}W × ${stripUnit(hStr)}H × ${stripUnit(dStr)}D ${displayUnit}`
      : formatWxHxD(rawSize, sourceScale, displayUnit);

  return { wStr, hStr, dStr, combined };
}

function drawCustomViewPanel(
  ctx: CanvasRenderingContext2D,
  panel: RenderedOrthoPanel,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  dimLabels: { wStr: string; hStr: string; dStr: string },
  options: {
    compact: boolean;
    showGrid: boolean;
    showDimensions: boolean;
    dimFontScale: "sm" | "md" | "lg";
  }
) {
  const { spec, canvas, spanH, spanV, frustumW, frustumH } = panel;
  const { compact, showGrid, showDimensions, dimFontScale } = options;
  const headerH = compact ? 38 : 48;
  const dimMarginBottom = showDimensions ? (compact ? 52 : 66) : compact ? 18 : 24;
  const dimMarginRight = showDimensions ? (compact ? 56 : 74) : compact ? 18 : 24;
  const dimMarginLeft = compact ? 22 : 34;
  const dimMarginTop = compact ? 16 : 24;

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  if (showGrid) {
    drawDraftingGrid(ctx, boxX, boxY + headerH, boxW, boxH - headerH, compact ? 32 : 44);
  }

  // Header strip inside panel
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(boxX, boxY, boxW, headerH);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(boxX, boxY + headerH);
  ctx.lineTo(boxX + boxW, boxY + headerH);
  ctx.stroke();

  const badgeW = compact ? 30 : 36;
  const badgeH = compact ? 22 : 26;
  const badgeX = boxX + 12;
  const badgeY = boxY + (headerH - badgeH) / 2;
  ctx.fillStyle = "#1e3a8a";
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${compact ? 12 : 14}px ui-monospace, SFMono-Regular, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(spec.code, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

  ctx.fillStyle = "#0f172a";
  ctx.font = `700 ${compact ? 14 : 17}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(spec.titleVi.toUpperCase(), badgeX + badgeW + 10, boxY + headerH / 2 + 0.5);

  const titleViWidth = ctx.measureText(spec.titleVi.toUpperCase()).width;
  ctx.fillStyle = "#64748b";
  ctx.font = `500 ${compact ? 11 : 13}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillText(
    `(${spec.titleEn})`,
    badgeX + badgeW + 18 + titleViWidth,
    boxY + headerH / 2 + 0.5
  );

  // Target rect for rendered orthographic image
  const availX = boxX + dimMarginLeft;
  const availY = boxY + headerH + dimMarginTop;
  const availW = boxW - dimMarginLeft - dimMarginRight;
  const availH = boxH - headerH - dimMarginTop - dimMarginBottom;

  const srcAspect = canvas.width / canvas.height;
  const availAspect = availW / availH;
  let drawW = availW;
  let drawH = availH;
  if (srcAspect > availAspect) {
    drawH = availW / srcAspect;
  } else {
    drawW = availH * srcAspect;
  }
  const drawX = availX + (availW - drawW) / 2;
  const drawY = availY + (availH - drawH) / 2;

  ctx.drawImage(canvas, drawX, drawY, drawW, drawH);

  if (showDimensions) {
    const modelPxW = (spanH / frustumW) * drawW;
    const modelPxH = (spanV / frustumH) * drawH;
    const modelLeft = drawX + (drawW - modelPxW) / 2;
    const modelRight = modelLeft + modelPxW;
    const modelTop = drawY + (drawH - modelPxH) / 2;
    const modelBottom = modelTop + modelPxH;

    const mapAxis = (axis: string) => {
      if (axis === "W") return dimLabels.wStr;
      if (axis === "H") return dimLabels.hStr;
      return dimLabels.dStr;
    };

    const horizStr = `${spec.horizLabel} = ${mapAxis(spec.horizLabel)}`;
    const vertStr = `${spec.vertLabel} = ${mapAxis(spec.vertLabel)}`;
    const scaleDelta = dimFontScale === "sm" ? -2 : dimFontScale === "lg" ? 3 : 0;
    const fontSize = Math.max(11, (compact ? 13 : 16) + scaleDelta);

    const dimLineY = Math.min(boxY + boxH - (compact ? 22 : 28), modelBottom + (compact ? 28 : 36));
    const dimLineX = Math.min(boxX + boxW - (compact ? 24 : 32), modelRight + (compact ? 30 : 38));

    drawHorizontalDimension(ctx, modelLeft, modelRight, modelBottom, dimLineY, horizStr, fontSize);
    drawVerticalDimension(ctx, modelTop, modelBottom, modelRight, dimLineX, vertStr, fontSize);
  }

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.25;
  ctx.strokeRect(boxX, boxY, boxW, boxH);
  ctx.restore();
}

function drawCustomTitleBlock(
  ctx: CanvasRenderingContext2D,
  sheetW: number,
  sheetH: number,
  margin: number,
  footerH: number,
  projectTitle: string,
  itemName: string,
  sheetTitle: string,
  sheetCode: string,
  sizeStr: string,
  displayUnit: DisplayUnit
) {
  const y = sheetH - margin - footerH;
  const w = sheetW - margin * 2;
  const dateStr = new Date().toLocaleDateString("vi-VN");

  ctx.save();
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(margin, y, w, footerH);
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin, y, w, footerH);

  const col1W = Math.round(w * 0.34);
  const col2W = Math.round(w * 0.28);
  const col3W = Math.round(w * 0.22);
  const x1 = margin + col1W;
  const x2 = x1 + col2W;
  const x3 = x2 + col3W;

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x1, y + footerH);
  ctx.moveTo(x2, y);
  ctx.lineTo(x2, y + footerH);
  ctx.moveTo(x3, y);
  ctx.lineTo(x3, y + footerH);
  ctx.stroke();

  drawWrappedTitleCell(ctx, margin, y, footerH, col1W, `Hạng mục · ${sheetTitle}`, itemName);
  drawWrappedTitleCell(ctx, x1, y, footerH, col2W, "Kích thước phủ bì (W × H × D)", sizeStr, true);
  drawWrappedTitleCell(ctx, x2, y, footerH, col3W, "Dự án / Mô hình", projectTitle || "Booth 3D");
  drawWrappedTitleCell(
    ctx,
    x3,
    y,
    footerH,
    w - col1W - col2W - col3W,
    `Mã bản vẽ · Đơn vị: ${displayUnit}`,
    `${sheetCode} · ${dateStr}`,
    true
  );
  ctx.restore();
}

const NOTE_PALETTE: Record<
  BvktNoteColor,
  { bg: string; border: string; text: string; pin: string }
> = {
  red: { bg: "#fef2f2", border: "#dc2626", text: "#991b1b", pin: "#dc2626" },
  blue: { bg: "#eff6ff", border: "#2563eb", text: "#1e3a8a", pin: "#2563eb" },
  teal: { bg: "#f0fdfa", border: "#0d9488", text: "#115e59", pin: "#0d9488" },
  slate: { bg: "#f8fafc", border: "#334155", text: "#0f172a", pin: "#0f172a" },
};

function drawCalloutNotesOnCanvas(
  ctx: CanvasRenderingContext2D,
  sheetW: number,
  sheetH: number,
  notes: BvktCalloutNote[]
) {
  if (notes.length === 0) return;
  notes.forEach((note, idx) => {
    const text = note.text.trim();
    if (!text) return;
    const palette = NOTE_PALETTE[note.color] || NOTE_PALETTE.red;
    const px = Math.max(40, Math.min(sheetW - 40, note.x * sheetW));
    const py = Math.max(40, Math.min(sheetH - 40, note.y * sheetH));

    ctx.save();
    ctx.font = "700 15px system-ui, -apple-system, sans-serif";
    const textW = ctx.measureText(text).width;
    const badgeR = 13;
    const padX = 14;
    const boxW = badgeR * 2 + textW + padX * 2 + 6;
    const boxH = 34;

    // Position label slightly above-right of anchor dot, staying inside bounds
    let bx = px + 14;
    let by = py - boxH - 12;
    if (bx + boxW > sheetW - 32) bx = px - boxW - 14;
    if (by < 32) by = py + 14;

    // Leader line from pin dot to box edge
    const lineTargetX = bx > px ? bx : bx + boxW;
    const lineTargetY = by + boxH / 2;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(lineTargetX, lineTargetY);
    ctx.stroke();

    // Anchor dot
    ctx.fillStyle = palette.pin;
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Callout box
    ctx.fillStyle = palette.bg;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.75;
    ctx.strokeRect(bx, by, boxW, boxH);

    // Number circle
    const numCx = bx + 10 + badgeR;
    const numCy = by + boxH / 2;
    ctx.fillStyle = palette.pin;
    ctx.beginPath();
    ctx.arc(numCx, numCy, badgeR - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 12px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(idx + 1), numCx, numCy + 0.5);

    // Text
    ctx.fillStyle = palette.text;
    ctx.font = "700 15px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, numCx + badgeR + 6, numCy + 0.5);
    ctx.restore();
  });
}

function renderCustomSummaryCoverSheets(
  projectTitle: string,
  overallRawSize: RawSize3D,
  sourceScale: SourceScale,
  displayUnit: DisplayUnit,
  footerNote: string,
  rows: SummaryCoverRow[]
): string[] {
  return renderSummaryCoverSheets(
    projectTitle,
    overallRawSize,
    sourceScale,
    displayUnit,
    rows,
    footerNote
  );
}

/**
 * Composes the entire editable BVKT preview package from cached 3D captures.
 * Runs purely on 2D Canvas so edits appear instantaneously.
 */
export function composeEditableBvktPackage(params: {
  capturedTargets: CapturedOrthoTarget[];
  overallRawSize: RawSize3D;
  sourceScale: SourceScale;
  items: EditableBvktTargetItem[];
  settings: BvktEditorSettings;
  notes: BvktCalloutNote[];
}): { pages: BvktPreviewPage[]; batch: OrthoBatchResult } {
  const { capturedTargets, overallRawSize, sourceScale, items, settings, notes } = params;
  const capturedMap = new Map(capturedTargets.map((c) => [c.id, c]));
  const activeItems = items.filter((it) => it.enabled && capturedMap.has(it.id));

  const pages: BvktPreviewPage[] = [];
  const sheets: GeneratedOrthoSheet[] = [];
  const summaryRows: {
    sheetCode: string;
    itemName: string;
    viewDesc: string;
    specText?: string;
    sizeText: string;
  }[] = [];

  for (const item of activeItems) {
    const captured = capturedMap.get(item.id);
    if (!captured) continue;

    const dims = getEffectiveItemDimStrings(
      item,
      captured.rawSize,
      sourceScale,
      settings.displayUnit
    );
    const cleanSpec = item.showSpecStrip ? item.productionSpec.trim() : "";
    const specGap = cleanSpec ? 10 : 0;
    const activePanels = captured.panels.filter((p) => item.visibleViews[p.spec.id] !== false);
    const panelsToUse = activePanels.length > 0 ? activePanels : captured.panels;
    const itemLabel = item.itemName.trim() || captured.defaultName;
    const sheetCode = item.sheetCode.trim() || "KT-01";

    if (settings.layoutMode === "combined2x2") {
      const combW = 1920;
      const combH = 1356;
      const combMargin = 28;
      const combFooterH = 66;
      const combGap = 16;

      const { canvas: combCanvas, ctx: combCtx } = createSupersampledSheetCanvas(combW, combH);
      const combSpecLayout = cleanSpec
        ? measureProductionSpecStrip(combCtx, combW, combMargin, cleanSpec)
        : null;
      const combSpecStripH = combSpecLayout ? combSpecLayout.stripH : 0;

      combCtx.fillStyle = "#ffffff";
      combCtx.fillRect(0, 0, combW, combH);
      combCtx.strokeStyle = "#1e293b";
      combCtx.lineWidth = 2;
      combCtx.strokeRect(
        combMargin - 6,
        combMargin - 6,
        combW - (combMargin - 6) * 2,
        combH - (combMargin - 6) * 2
      );

      const gridAreaW = combW - combMargin * 2;
      const gridAreaH = combH - combMargin * 2 - combFooterH - combGap - combSpecStripH - specGap;

      // Adapt grid gracefully if user hides some views (1 view = full, 2 views = 2x1, 3-4 views = 2x2)
      const count = panelsToUse.length;
      const cols = count === 1 ? 1 : 2;
      const rows = count <= 2 ? 1 : 2;
      const cellW = (gridAreaW - combGap * (cols - 1)) / cols;
      const cellH = (gridAreaH - combGap * (rows - 1)) / rows;

      panelsToUse.forEach((panel, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cellX = combMargin + col * (cellW + combGap);
        const cellY = combMargin + row * (cellH + combGap);
        drawCustomViewPanel(combCtx, panel, cellX, cellY, cellW, cellH, dims, {
          compact: rows > 1,
          showGrid: settings.showGrid,
          showDimensions: settings.showDimensions,
          dimFontScale: settings.dimFontScale,
        });
      });

      if (combSpecLayout) {
        drawProductionSpecStrip(
          combCtx,
          combW,
          combH - combMargin - combFooterH - combSpecStripH - specGap,
          combMargin,
          combSpecLayout
        );
      }

      const viewTitleLabel =
        count === 4
          ? "4 mặt chiếu thẳng góc (2×2)"
          : `${count} mặt chiếu (${panelsToUse.map((p) => p.spec.titleVi).join(", ")})`;

      drawCustomTitleBlock(
        combCtx,
        combW,
        combH,
        combMargin,
        combFooterH,
        settings.projectTitle,
        itemLabel,
        viewTitleLabel,
        sheetCode,
        dims.combined,
        settings.displayUnit
      );

      const sheetNotes = notes.filter(
        (n) => n.targetId === item.id && n.sheetScope === "combined"
      );
      drawCalloutNotesOnCanvas(combCtx, combW, combH, sheetNotes);

      const dataUrl = combCanvas.toDataURL("image/png");
      const sheetObj: GeneratedOrthoSheet = {
        id: `${item.id}-combined`,
        title: `BVKT — ${itemLabel} (${count} mặt chiếu)`,
        dataUrl,
        itemName: itemLabel,
        sizeText: dims.combined,
        sheetCode,
      };
      sheets.push(sheetObj);
      pages.push({
        id: sheetObj.id,
        kind: "combined",
        targetId: item.id,
        sheetCode,
        title: itemLabel,
        subtitle: count === 4 ? "4 mặt chiếu (2×2)" : `${count} mặt chiếu`,
        dataUrl,
      });
      summaryRows.push({
        sheetCode,
        itemName: itemLabel,
        viewDesc: panelsToUse.map((p) => p.spec.titleVi).join(" + "),
        specText: cleanSpec || undefined,
        sizeText: dims.combined,
      });
    } else {
      panelsToUse.forEach((panel, viewIdx) => {
        const sheetW = 1600;
        const sheetH = 1130;
        const margin = 28;
        const footerH = 66;
        const gap = 14;
        const code = `${sheetCode}.${viewIdx + 1}`;

        const { canvas, ctx } = createSupersampledSheetCanvas(sheetW, sheetH);
        const specLayout = cleanSpec
          ? measureProductionSpecStrip(ctx, sheetW, margin, cleanSpec)
          : null;
        const specStripH = specLayout ? specLayout.stripH : 0;

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, sheetW, sheetH);
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2;
        ctx.strokeRect(
          margin - 6,
          margin - 6,
          sheetW - (margin - 6) * 2,
          sheetH - (margin - 6) * 2
        );

        drawCustomViewPanel(
          ctx,
          panel,
          margin,
          margin,
          sheetW - margin * 2,
          sheetH - margin * 2 - footerH - gap - specStripH - specGap,
          dims,
          {
            compact: false,
            showGrid: settings.showGrid,
            showDimensions: settings.showDimensions,
            dimFontScale: settings.dimFontScale,
          }
        );

        if (specLayout) {
          drawProductionSpecStrip(
            ctx,
            sheetW,
            sheetH - margin - footerH - specStripH - specGap,
            margin,
            specLayout
          );
        }

        drawCustomTitleBlock(
          ctx,
          sheetW,
          sheetH,
          margin,
          footerH,
          settings.projectTitle,
          itemLabel,
          `${panel.spec.titleVi} (${panel.spec.titleEn})`,
          code,
          dims.combined,
          settings.displayUnit
        );

        const sheetNotes = notes.filter(
          (n) => n.targetId === item.id && n.sheetScope === panel.spec.id
        );
        drawCalloutNotesOnCanvas(ctx, sheetW, sheetH, sheetNotes);

        const dataUrl = canvas.toDataURL("image/png");
        const sheetObj: GeneratedOrthoSheet = {
          id: `${item.id}-${panel.spec.id}`,
          title: `BVKT — ${itemLabel} (${panel.spec.titleVi})`,
          dataUrl,
          itemName: itemLabel,
          sizeText: dims.combined,
          sheetCode: code,
        };
        sheets.push(sheetObj);
        pages.push({
          id: sheetObj.id,
          kind: "single",
          targetId: item.id,
          viewId: panel.spec.id,
          sheetCode: code,
          title: itemLabel,
          subtitle: panel.spec.titleVi,
          dataUrl,
        });
        summaryRows.push({
          sheetCode: code,
          itemName: itemLabel,
          viewDesc: panel.spec.titleVi,
          specText: cleanSpec || undefined,
          sizeText: dims.combined,
        });
      });
    }
  }

  let summaryCoverDataUrls: string[] = [];
  if (settings.includeCover && sheets.length > 0) {
    summaryCoverDataUrls = renderCustomSummaryCoverSheets(
      settings.projectTitle,
      overallRawSize,
      sourceScale,
      settings.displayUnit,
      settings.coverFooterNote,
      summaryRows
    );
    const totalCover = summaryCoverDataUrls.length;
    const coverPages: BvktPreviewPage[] = summaryCoverDataUrls.map((coverUrl, idx) => ({
      id: idx === 0 ? "bvkt-cover" : `bvkt-cover-${idx + 1}`,
      kind: "cover",
      sheetCode: totalCover > 1 ? `KT-00.${idx + 1}` : "KT-00",
      title:
        totalCover > 1
          ? `Mục lục BVKT (Trang ${idx + 1}/${totalCover})`
          : "Mục lục BVKT & Bảng kích thước",
      subtitle: `${summaryRows.length} bản vẽ chi tiết`,
      dataUrl: coverUrl,
    }));
    pages.unshift(...coverPages);
  }

  const summaryCoverDataUrl = summaryCoverDataUrls[0] ?? null;

  return {
    pages,
    batch: {
      sheets,
      summaryCoverDataUrl,
      summaryCoverDataUrls,
    },
  };
}

