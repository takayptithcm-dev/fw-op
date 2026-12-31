import jsPDF from "jspdf";

export type MarkupTool =
  | "sketch"
  | "arrow"
  | "polyline"
  | "rect"
  | "ellipse"
  | "cloud"
  | "text"
  | "eraser";

export type MarkupLineStyle = "solid" | "dashed" | "dotted";

export interface MarkupPoint {
  /** Normalized viewport X in [0..1] */
  x: number;
  /** Normalized viewport Y in [0..1] */
  y: number;
  /** Optional stylus/velocity pressure factor in [0.2..1] */
  p?: number;
}

export interface MarkupBase {
  id: string;
  color: string;
  strokeWidth: number; // Base stroke width in px at reference height 900px
  lineStyle: MarkupLineStyle;
}

export interface MarkupSketchItem extends MarkupBase {
  kind: "sketch";
  points: MarkupPoint[];
  tapered?: boolean;
  arrowhead?: boolean;
}

export interface MarkupArrowItem extends MarkupBase {
  kind: "arrow";
  start: MarkupPoint;
  end: MarkupPoint;
  arrowhead: boolean;
}

export interface MarkupPolylineItem extends MarkupBase {
  kind: "polyline";
  points: MarkupPoint[];
  arrowhead?: boolean;
}

export interface MarkupRectItem extends MarkupBase {
  kind: "rect";
  start: MarkupPoint;
  end: MarkupPoint;
}

export interface MarkupEllipseItem extends MarkupBase {
  kind: "ellipse";
  start: MarkupPoint;
  end: MarkupPoint;
}

export interface MarkupCloudItem extends MarkupBase {
  kind: "cloud";
  start: MarkupPoint;
  end: MarkupPoint;
}

export interface MarkupTextItem extends MarkupBase {
  kind: "text";
  position: MarkupPoint;
  text: string;
  fontSize: number; // Base font size in px at reference height 900px
  hasBackground?: boolean;
}

export type MarkupItem =
  | MarkupSketchItem
  | MarkupArrowItem
  | MarkupPolylineItem
  | MarkupRectItem
  | MarkupEllipseItem
  | MarkupCloudItem
  | MarkupTextItem;

export interface MarkupCameraState {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface SavedViewportMarkup {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  camera: MarkupCameraState;
  aspectRatio: number;
  items: MarkupItem[];
  visible: boolean;
  thumbnailDataUrl?: string;
}

export const MARKUP_COLOR_PRESETS: { hex: string; label: string }[] = [
  { hex: "#ef4444", label: "Đỏ kỹ thuật" },
  { hex: "#f59e0b", label: "Vàng cam" },
  { hex: "#2563eb", label: "Xanh dương" },
  { hex: "#10b981", label: "Xanh lá" },
  { hex: "#a855f7", label: "Tím" },
  { hex: "#ffffff", label: "Trắng" },
  { hex: "#0f172a", label: "Đen" },
];

const REFERENCE_HEIGHT = 900;

function getScaleFactor(height: number): number {
  return Math.max(0.45, height / REFERENCE_HEIGHT);
}

function applyLineDash(
  ctx: CanvasRenderingContext2D,
  lineStyle: MarkupLineStyle,
  strokePx: number
) {
  if (lineStyle === "dashed") {
    ctx.setLineDash([Math.max(8, strokePx * 3.2), Math.max(6, strokePx * 2.1)]);
  } else if (lineStyle === "dotted") {
    ctx.setLineDash([Math.max(1.5, strokePx * 0.4), Math.max(6, strokePx * 2.2)]);
  } else {
    ctx.setLineDash([]);
  }
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  tipX: number,
  tipY: number,
  strokePx: number,
  color: string
) {
  const dx = tipX - fromX;
  const dy = tipY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.max(11, strokePx * 3.6);
  const spread = Math.PI / 6.2;

  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, strokePx * 0.65);
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(
    tipX - headLen * Math.cos(angle - spread),
    tipY - headLen * Math.sin(angle - spread)
  );
  ctx.lineTo(
    tipX - headLen * 0.72 * Math.cos(angle),
    tipY - headLen * 0.72 * Math.sin(angle)
  );
  ctx.lineTo(
    tipX - headLen * Math.cos(angle + spread),
    tipY - headLen * Math.sin(angle + spread)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Generates perimeter waypoints for a CAD/Rhino Revision Cloud around [x1,y1]..[x2,y2].
 */
function drawRevisionCloud(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokePx: number
) {
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  const w = right - left;
  const h = bottom - top;
  if (w < 6 || h < 6) {
    ctx.strokeRect(left, top, w, h);
    return;
  }

  const perim = 2 * (w + h);
  const targetArcSpan = Math.max(16, Math.min(34, perim / 18, strokePx * 7.5));

  // Build clockwise perimeter points
  const pts: { x: number; y: number }[] = [];
  const addEdge = (ax: number, ay: number, bx: number, by: number) => {
    const edgeLen = Math.hypot(bx - ax, by - ay);
    const segs = Math.max(2, Math.round(edgeLen / targetArcSpan));
    for (let i = 0; i < segs; i++) {
      const t = i / segs;
      pts.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t });
    }
  };

  addEdge(left, top, right, top);
  addEdge(right, top, right, bottom);
  addEdge(right, bottom, left, bottom);
  addEdge(left, bottom, left, top);

  if (pts.length < 4) return;

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.5) continue;
    // Outward normal for clockwise perimeter in screen coords (Y down): (dy, -dx)
    const nx = dy / segLen;
    const ny = -dx / segLen;
    const bulge = segLen * 0.52;
    const cx = mx + nx * bulge;
    const cy = my + ny * bulge;
    ctx.quadraticCurveTo(cx, cy, b.x, b.y);
  }
  ctx.closePath();
  ctx.stroke();
}

export function measureMarkupTextBox(
  ctx: CanvasRenderingContext2D,
  item: MarkupTextItem,
  width: number,
  height: number
): { x: number; y: number; w: number; h: number; lines: string[]; fontPx: number; lineH: number; padX: number; padY: number } {
  const scale = getScaleFactor(height);
  const fontPx = Math.max(12, Math.round(item.fontSize * scale));
  const lineH = Math.round(fontPx * 1.32);
  const padX = Math.round(fontPx * 0.52);
  const padY = Math.round(fontPx * 0.34);

  ctx.save();
  ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  const lines = (item.text || "Ghi chú").split(/\r?\n/);
  let maxW = 24;
  for (const line of lines) {
    const m = ctx.measureText(line || " ").width;
    if (m > maxW) maxW = m;
  }
  ctx.restore();

  const x = item.position.x * width;
  const y = item.position.y * height;
  const boxW = maxW + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  return { x, y, w: boxW, h: boxH, lines, fontPx, lineH, padX, padY };
}

export function renderMarkupItemsToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  items: MarkupItem[],
  options?: {
    hoveredEraseId?: string | null;
    selectedTextId?: string | null;
    inProgressItem?: MarkupItem | null;
    polylineCursor?: MarkupPoint | null;
  }
) {
  const scale = getScaleFactor(height);
  const allItems = options?.inProgressItem ? [...items, options.inProgressItem] : items;

  for (const item of allItems) {
    const isEraseHover = options?.hoveredEraseId === item.id;
    const isSelectedText = options?.selectedTextId === item.id;
    const strokePx = Math.max(1.5, item.strokeWidth * scale);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = isEraseHover ? "#fb7185" : item.color;
    ctx.fillStyle = isEraseHover ? "#fb7185" : item.color;
    ctx.lineWidth = isEraseHover ? strokePx + 2.5 : strokePx;
    if (isEraseHover) {
      ctx.globalAlpha = 0.55;
    }

    if (item.kind === "sketch") {
      const pts = item.points;
      if (pts.length === 1) {
        const px = pts[0].x * width;
        const py = pts[0].y * height;
        ctx.beginPath();
        ctx.arc(px, py, strokePx * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else if (pts.length >= 2) {
        if (item.tapered && item.lineStyle === "solid") {
          // Rhino-style variable-width tapered freehand ink
          ctx.setLineDash([]);
          for (let i = 1; i < pts.length; i++) {
            const p0 = pts[i - 1];
            const p1 = pts[i];
            const t = i / (pts.length - 1);
            // Subtle end-taper combined with pointer pressure
            const endTaper = Math.min(1, Math.min(t * 7, (1 - t) * 7) * 0.55 + 0.45);
            const pressure = p1.p !== undefined ? 0.4 + p1.p * 0.85 : 1;
            ctx.lineWidth = Math.max(1.1, strokePx * endTaper * pressure);
            ctx.beginPath();
            ctx.moveTo(p0.x * width, p0.y * height);
            ctx.lineTo(p1.x * width, p1.y * height);
            ctx.stroke();
          }
        } else {
          applyLineDash(ctx, item.lineStyle, strokePx);
          ctx.beginPath();
          ctx.moveTo(pts[0].x * width, pts[0].y * height);
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = ((pts[i].x + pts[i + 1].x) * 0.5) * width;
            const yc = ((pts[i].y + pts[i + 1].y) * 0.5) * height;
            ctx.quadraticCurveTo(pts[i].x * width, pts[i].y * height, xc, yc);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x * width, last.y * height);
          ctx.stroke();
        }

        if (item.arrowhead && pts.length >= 2) {
          const tip = pts[pts.length - 1];
          // Look back a few samples for stable tangent direction
          const backIdx = Math.max(0, pts.length - 5);
          const back = pts[backIdx];
          drawArrowhead(
            ctx,
            back.x * width,
            back.y * height,
            tip.x * width,
            tip.y * height,
            strokePx,
            isEraseHover ? "#fb7185" : item.color
          );
        }
      }
    } else if (item.kind === "arrow") {
      applyLineDash(ctx, item.lineStyle, strokePx);
      const x1 = item.start.x * width;
      const y1 = item.start.y * height;
      const x2 = item.end.x * width;
      const y2 = item.end.y * height;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (item.arrowhead) {
        drawArrowhead(
          ctx,
          x1,
          y1,
          x2,
          y2,
          strokePx,
          isEraseHover ? "#fb7185" : item.color
        );
      }
    } else if (item.kind === "polyline") {
      const pts = item.points;
      const renderPts =
        options?.inProgressItem?.id === item.id && options.polylineCursor
          ? [...pts, options.polylineCursor]
          : pts;
      if (renderPts.length >= 2) {
        applyLineDash(ctx, item.lineStyle, strokePx);
        ctx.beginPath();
        ctx.moveTo(renderPts[0].x * width, renderPts[0].y * height);
        for (let i = 1; i < renderPts.length; i++) {
          ctx.lineTo(renderPts[i].x * width, renderPts[i].y * height);
        }
        ctx.stroke();
        if (item.arrowhead) {
          const prev = renderPts[renderPts.length - 2];
          const tip = renderPts[renderPts.length - 1];
          drawArrowhead(
            ctx,
            prev.x * width,
            prev.y * height,
            tip.x * width,
            tip.y * height,
            strokePx,
            isEraseHover ? "#fb7185" : item.color
          );
        }
      }
      // Show subtle vertex dots while actively drafting a polyline
      if (options?.inProgressItem?.id === item.id) {
        ctx.setLineDash([]);
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(p.x * width, p.y * height, Math.max(3, strokePx * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (item.kind === "rect") {
      applyLineDash(ctx, item.lineStyle, strokePx);
      const x = Math.min(item.start.x, item.end.x) * width;
      const y = Math.min(item.start.y, item.end.y) * height;
      const w = Math.abs(item.end.x - item.start.x) * width;
      const h = Math.abs(item.end.y - item.start.y) * height;
      ctx.strokeRect(x, y, w, h);
    } else if (item.kind === "ellipse") {
      applyLineDash(ctx, item.lineStyle, strokePx);
      const cx = ((item.start.x + item.end.x) * 0.5) * width;
      const cy = ((item.start.y + item.end.y) * 0.5) * height;
      const rx = Math.abs(item.end.x - item.start.x) * width * 0.5;
      const ry = Math.abs(item.end.y - item.start.y) * height * 0.5;
      if (rx >= 1 && ry >= 1) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (item.kind === "cloud") {
      applyLineDash(ctx, item.lineStyle, strokePx);
      drawRevisionCloud(
        ctx,
        item.start.x * width,
        item.start.y * height,
        item.end.x * width,
        item.end.y * height,
        strokePx
      );
    } else if (item.kind === "text") {
      const box = measureMarkupTextBox(ctx, item, width, height);
      const useBg = item.hasBackground !== false;
      const isWhiteText = item.color.toLowerCase() === "#ffffff";

      if (useBg) {
        ctx.setLineDash([]);
        ctx.fillStyle = isWhiteText
          ? "rgba(15, 23, 42, 0.86)"
          : "rgba(255, 255, 255, 0.92)";
        ctx.strokeStyle = isEraseHover ? "#fb7185" : item.color;
        ctx.lineWidth = Math.max(1.5, Math.min(3, strokePx * 0.7));

        const r = Math.max(6, Math.round(box.fontPx * 0.35));
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, box.w, box.h, r);
        ctx.fill();
        ctx.stroke();
      } else if (isSelectedText) {
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(box.x - 2, box.y - 2, box.w + 4, box.h + 4);
      }

      ctx.font = `700 ${box.fontPx}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillStyle = isEraseHover ? "#fb7185" : item.color;
      if (!useBg) {
        ctx.shadowColor = isWhiteText ? "rgba(0,0,0,0.7)" : "rgba(255,255,255,0.85)";
        ctx.shadowBlur = 4;
      }
      for (let i = 0; i < box.lines.length; i++) {
        ctx.fillText(box.lines[i], box.x + box.padX, box.y + box.padY + i * box.lineH);
      }
    }

    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/*  Hit-Testing (for Rhino Interactive Eraser & Text Move/Edit)               */
/* -------------------------------------------------------------------------- */

function distPointToSegmentPx(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function hitTestMarkupItem(
  ctx: CanvasRenderingContext2D | null,
  item: MarkupItem,
  nx: number,
  ny: number,
  width: number,
  height: number,
  hitRadiusPx = 12
): boolean {
  const px = nx * width;
  const py = ny * height;
  const scale = getScaleFactor(height);
  const tol = Math.max(hitRadiusPx, item.strokeWidth * scale * 1.4);

  if (item.kind === "sketch" || item.kind === "polyline") {
    const pts = item.points;
    if (pts.length === 0) return false;
    if (pts.length === 1) {
      return Math.hypot(px - pts[0].x * width, py - pts[0].y * height) <= tol;
    }
    for (let i = 1; i < pts.length; i++) {
      const d = distPointToSegmentPx(
        px,
        py,
        pts[i - 1].x * width,
        pts[i - 1].y * height,
        pts[i].x * width,
        pts[i].y * height
      );
      if (d <= tol) return true;
    }
    return false;
  }

  if (item.kind === "arrow") {
    return (
      distPointToSegmentPx(
        px,
        py,
        item.start.x * width,
        item.start.y * height,
        item.end.x * width,
        item.end.y * height
      ) <= tol
    );
  }

  if (item.kind === "rect" || item.kind === "cloud") {
    const x1 = Math.min(item.start.x, item.end.x) * width;
    const x2 = Math.max(item.start.x, item.end.x) * width;
    const y1 = Math.min(item.start.y, item.end.y) * height;
    const y2 = Math.max(item.start.y, item.end.y) * height;
    const extra = item.kind === "cloud" ? tol + 10 : tol;
    return (
      distPointToSegmentPx(px, py, x1, y1, x2, y1) <= extra ||
      distPointToSegmentPx(px, py, x2, y1, x2, y2) <= extra ||
      distPointToSegmentPx(px, py, x2, y2, x1, y2) <= extra ||
      distPointToSegmentPx(px, py, x1, y2, x1, y1) <= extra
    );
  }

  if (item.kind === "ellipse") {
    const cx = ((item.start.x + item.end.x) * 0.5) * width;
    const cy = ((item.start.y + item.end.y) * 0.5) * height;
    const rx = Math.max(4, Math.abs(item.end.x - item.start.x) * width * 0.5);
    const ry = Math.max(4, Math.abs(item.end.y - item.start.y) * height * 0.5);
    const dx = (px - cx) / rx;
    const dy = (py - cy) / ry;
    const normDist = Math.hypot(dx, dy);
    const tolNorm = tol / Math.min(rx, ry);
    return Math.abs(normDist - 1) <= Math.max(0.14, tolNorm);
  }

  if (item.kind === "text") {
    if (ctx) {
      const box = measureMarkupTextBox(ctx, item, width, height);
      return (
        px >= box.x - 6 &&
        px <= box.x + box.w + 6 &&
        py >= box.y - 6 &&
        py <= box.y + box.h + 6
      );
    }
    const tx = item.position.x * width;
    const ty = item.position.y * height;
    return Math.hypot(px - tx, py - ty) <= 40;
  }

  return false;
}

/* -------------------------------------------------------------------------- */
/*  Compositing WebGL + Vector Markup to Crisp PNG & Panel Thumbnails         */
/* -------------------------------------------------------------------------- */

export function compositeViewportWithMarkup(
  webglCanvas: HTMLCanvasElement,
  items: MarkupItem[],
  options?: {
    titleBadge?: string;
    subtitle?: string;
    maxWidth?: number;
  }
): string {
  const srcW = webglCanvas.width || 1280;
  const srcH = webglCanvas.height || 720;
  let outW = srcW;
  let outH = srcH;

  if (options?.maxWidth && outW > options.maxWidth) {
    const ratio = options.maxWidth / outW;
    outW = Math.round(outW * ratio);
    outH = Math.round(outH * ratio);
  }

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return webglCanvas.toDataURL("image/png");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(webglCanvas, 0, 0, outW, outH);
  renderMarkupItemsToCanvas(ctx, outW, outH, items);

  if (options?.titleBadge) {
    const scale = getScaleFactor(outH);
    const fontPx = Math.max(12, Math.round(14 * scale));
    const subPx = Math.max(10, Math.round(11 * scale));
    const padX = Math.round(14 * scale);
    const padY = Math.round(9 * scale);
    const margin = Math.round(16 * scale);

    ctx.save();
    ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    const titleW = ctx.measureText(options.titleBadge).width;
    ctx.font = `500 ${subPx}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    const subW = options.subtitle ? ctx.measureText(options.subtitle).width : 0;
    const boxW = Math.max(titleW, subW) + padX * 2;
    const boxH =
      padY * 2 + fontPx + (options.subtitle ? Math.round(subPx * 1.45) : 0);

    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(margin, margin, boxW, boxH, Math.round(8 * scale));
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "top";
    ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    ctx.fillText(options.titleBadge, margin + padX, margin + padY);

    if (options.subtitle) {
      ctx.fillStyle = "#cbd5e1";
      ctx.font = `500 ${subPx}px "Plus Jakarta Sans", -apple-system, sans-serif`;
      ctx.fillText(
        options.subtitle,
        margin + padX,
        margin + padY + Math.round(fontPx * 1.25)
      );
    }
    ctx.restore();
  }

  return canvas.toDataURL("image/png");
}

export function generateMarkupThumbnail(
  webglCanvas: HTMLCanvasElement,
  items: MarkupItem[]
): string {
  const srcW = webglCanvas.width || 640;
  const srcH = webglCanvas.height || 360;
  const targetW = 320;
  const targetH = Math.max(160, Math.round((srcH / srcW) * targetW));
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(webglCanvas, 0, 0, targetW, targetH);
  renderMarkupItemsToCanvas(ctx, targetW, targetH, items);
  return canvas.toDataURL("image/jpeg", 0.8);
}

/* -------------------------------------------------------------------------- */
/*  Local Storage Persistence (per 3D model filename)                         */
/* -------------------------------------------------------------------------- */

function getMarkupStorageKey(modelName: string): string {
  return `booth3d_markups_v1_${(modelName || "default").trim().toLowerCase()}`;
}

function isVec3(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

export function loadSavedMarkups(modelName: string): SavedViewportMarkup[] {
  try {
    const raw = localStorage.getItem(getMarkupStorageKey(modelName));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is SavedViewportMarkup =>
          Boolean(
            m &&
              typeof m.id === "string" &&
              m.camera &&
              isVec3(m.camera.position) &&
              isVec3(m.camera.target) &&
              Array.isArray(m.items)
          )
      )
      .map((m, idx) => ({
        ...m,
        name:
          typeof m.name === "string" && m.name.trim()
            ? m.name
            : `Note ${String(idx + 1).padStart(2, "0")}`,
        createdAt: typeof m.createdAt === "number" ? m.createdAt : Date.now(),
        updatedAt: typeof m.updatedAt === "number" ? m.updatedAt : Date.now(),
        visible: typeof m.visible === "boolean" ? m.visible : true,
      }));
  } catch {
    return [];
  }
}

export function persistSavedMarkups(
  modelName: string,
  markups: SavedViewportMarkup[]
): void {
  const key = getMarkupStorageKey(modelName);
  try {
    const serialized = JSON.stringify(markups);
    // Keep storage footprint modest (< 650 KB) so browser localStorage never fills up
    if (serialized.length <= 650_000) {
      localStorage.setItem(key, serialized);
      return;
    }
    const compact = markups.map(({ thumbnailDataUrl: _drop, ...rest }) => rest);
    localStorage.setItem(key, JSON.stringify(compact));
  } catch {
    // Fallback without thumbnails if storage quota is tight
    try {
      const compact = markups.map(({ thumbnailDataUrl: _drop, ...rest }) => rest);
      localStorage.setItem(key, JSON.stringify(compact));
    } catch {
      // Ignore quota errors gracefully
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Batch Export: Multi-Page A4 Landscape PDF & Sequential High-Res PNGs      */
/* -------------------------------------------------------------------------- */

export interface MarkupExportPageInput {
  title: string;
  imageDataUrl: string;
  strokeCount: number;
  updatedAt: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Renders each Markup view onto a crisp A4 Landscape presentation sheet (2100×1485)
 * with Vietnamese typography, header/footer metadata, and embeds all pages into 1 PDF.
 */
export async function exportMarkupsToPdf(
  pages: MarkupExportPageInput[],
  options: {
    modelName: string;
    overallDimsText?: string;
  }
): Promise<void> {
  if (pages.length === 0) return;

  const PAGE_W = 2100;
  const PAGE_H = 1485; // Exact A4 Landscape ratio (297 x 210 mm)
  const PDF_OUT_W = 2970;
  const PDF_OUT_H = 2100; // ~254 DPI A4 Landscape supersampled output
  const PDF_SCALE = PDF_OUT_W / PAGE_W;
  const MARGIN = 56;
  const HEADER_H = 104;
  const FOOTER_H = 72;

  const pdf = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const safeModel = (options.modelName || "Booth_3D").replace(/\.[^/.]+$/, "");
  const canvas = document.createElement("canvas");
  canvas.width = PDF_OUT_W;
  canvas.height = PDF_OUT_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Không thể khởi tạo canvas xuất PDF Note.");
  }

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const img = await loadImageElement(page.imageDataUrl);

    ctx.setTransform(PDF_SCALE, 0, 0, PDF_SCALE, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Clean white technical sheet background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    // Outer technical frame
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.strokeRect(MARGIN, MARGIN, PAGE_W - MARGIN * 2, PAGE_H - MARGIN * 2);

    // Header band
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(MARGIN, MARGIN, PAGE_W - MARGIN * 2, HEADER_H);

    // Rose accent bar on left edge of header
    ctx.fillStyle = "#e11d48";
    ctx.fillRect(MARGIN, MARGIN, 12, HEADER_H);

    // Header title
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "top";
    ctx.font = '700 34px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(page.title || `Note ${i + 1}`, MARGIN + 34, MARGIN + 20);

    // Header subtitle
    ctx.fillStyle = "#cbd5e1";
    ctx.font = '500 20px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    const subParts = [`Mô hình 3D: ${options.modelName || "Booth 3D"}`];
    if (options.overallDimsText) {
      subParts.push(`Kích thước tổng: ${options.overallDimsText}`);
    }
    ctx.fillText(subParts.join("  ·  "), MARGIN + 34, MARGIN + 64);

    // Page counter badge on right side of header
    const pageLabel = `TRANG ${i + 1} / ${pages.length}`;
    ctx.font = '700 22px "JetBrains Mono", monospace';
    const badgeW = ctx.measureText(pageLabel).width + 38;
    const badgeX = PAGE_W - MARGIN - badgeW - 24;
    const badgeY = MARGIN + 30;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, 44, 8);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(pageLabel, badgeX + 19, badgeY + 23);

    // Image stage area
    const stageX = MARGIN + 28;
    const stageY = MARGIN + HEADER_H + 24;
    const stageW = PAGE_W - MARGIN * 2 - 56;
    const stageH = PAGE_H - MARGIN * 2 - HEADER_H - FOOTER_H - 48;

    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(stageX, stageY, stageW, stageH);

    // Aspect-fit image cleanly inside stage
    const imgRatio = img.width / Math.max(img.height, 1);
    const stageRatio = stageW / Math.max(stageH, 1);
    let drawW = stageW;
    let drawH = stageH;
    if (imgRatio > stageRatio) {
      drawH = stageW / imgRatio;
    } else {
      drawW = stageH * imgRatio;
    }
    const drawX = stageX + (stageW - drawW) * 0.5;
    const drawY = stageY + (stageH - drawH) * 0.5;
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.strokeRect(stageX, stageY, stageW, stageH);

    // Footer band
    const footerY = PAGE_H - MARGIN - FOOTER_H;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(MARGIN, footerY, PAGE_W - MARGIN * 2, FOOTER_H);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN, footerY);
    ctx.lineTo(PAGE_W - MARGIN, footerY);
    ctx.stroke();

    ctx.fillStyle = "#334155";
    ctx.textBaseline = "middle";
    ctx.font = '600 20px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(
      `Ghi chú 3D Note  ·  ${page.strokeCount} nét vẽ / chú thích`,
      MARGIN + 28,
      footerY + FOOTER_H * 0.5
    );

    const timeStr = new Date(page.updatedAt).toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    ctx.fillStyle = "#64748b";
    ctx.font = '500 19px "JetBrains Mono", monospace';
    const timeW = ctx.measureText(timeStr).width;
    ctx.fillText(timeStr, PAGE_W - MARGIN - timeW - 28, footerY + FOOTER_H * 0.5);

    const sheetDataUrl = canvas.toDataURL("image/png");
    if (i > 0) pdf.addPage("a4", "landscape");
    pdf.addImage(sheetDataUrl, "PNG", 0, 0, 297, 210, undefined, "FAST");
  }

  pdf.save(`${safeModel}_Note_3D.pdf`);
}

/**
 * Triggers sequential PNG downloads with a short stagger so browsers do not drop batch downloads.
 */
export async function triggerSequentialPngDownloads(
  files: { dataUrl: string; fileName: string }[]
): Promise<void> {
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const a = document.createElement("a");
    a.href = f.dataUrl;
    a.download = f.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (i < files.length - 1) {
      await new Promise((r) => window.setTimeout(r, 180));
    }
  }
}

