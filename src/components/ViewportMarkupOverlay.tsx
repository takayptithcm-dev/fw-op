import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COMPACT_SCREEN } from "../hooks/useMediaQuery";
import {
  ArrowUpRight,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Cloud,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileDown,
  FileImage,
  Loader2,
  Lock,
  Move3D,
  Pencil,
  PenTool,
  Plus,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import {
  MARKUP_COLOR_PRESETS,
  MarkupItem,
  MarkupLineStyle,
  MarkupPoint,
  MarkupTextItem,
  MarkupTool,
  SavedViewportMarkup,
  hitTestMarkupItem,
  renderMarkupItemsToCanvas,
} from "../utils/markup3D";

interface ViewportMarkupOverlayProps {
  /** True when user is actively sketching/annotating (camera locked) */
  isEditing: boolean;
  /** Passive items displayed when a saved Markup View is restored (camera unlocked until user orbits) */
  passiveMarkup: SavedViewportMarkup | null;
  /** Active editing items */
  items: MarkupItem[];
  onChangeItems: (next: MarkupItem[]) => void;
  /** Currently edited saved markup ID (null when drafting a new unsaved markup) */
  editingMarkupId: string | null;
  editingMarkupName: string;
  onChangeEditingMarkupName: (name: string) => void;
  /** All saved markups for the current 3D model (shown in the right-side panel) */
  savedMarkups: SavedViewportMarkup[];
  /** Export busy state */
  exportingMarkups?: boolean;
  /** Dark studio theme flag */
  darkStudio: boolean;
  /** Actions */
  onSaveMarkup: () => void;
  onExportPng: () => void;
  onInsertToBvkt?: () => void;
  onInsertToRender?: () => void;
  onExitMarkupMode: () => void;
  onStartEditPassive?: (markup: SavedViewportMarkup) => void;
  onDismissPassive?: () => void;
  onEditSavedMarkup: (markup: SavedViewportMarkup) => void;
  onRenameSavedMarkup: (markupId: string, nextName: string) => void;
  onDeleteSavedMarkup: (markupId: string) => void;
  onBatchExportMarkups: (
    format: "pdf" | "png" | "bvkt",
    targets: SavedViewportMarkup[]
  ) => void;
}

interface PendingTextDraft {
  id: string | null; // null = creating new, string = editing existing text item
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  text: string;
}

const MAX_UNDO_HISTORY = 40;

function snapAnglePoint(start: MarkupPoint, raw: MarkupPoint, width: number, height: number): MarkupPoint {
  const dx = (raw.x - start.x) * width;
  const dy = (raw.y - start.y) * height;
  const len = Math.hypot(dx, dy);
  if (len < 1) return raw;
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.max(0, Math.min(1, start.x + (Math.cos(snapped) * len) / width)),
    y: Math.max(0, Math.min(1, start.y + (Math.sin(snapped) * len) / height)),
  };
}

function snapSquarePoint(start: MarkupPoint, raw: MarkupPoint, width: number, height: number): MarkupPoint {
  const dx = (raw.x - start.x) * width;
  const dy = (raw.y - start.y) * height;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: Math.max(0, Math.min(1, start.x + (Math.sign(dx || 1) * side) / width)),
    y: Math.max(0, Math.min(1, start.y + (Math.sign(dy || 1) * side) / height)),
  };
}

export function ViewportMarkupOverlay({
  isEditing,
  passiveMarkup,
  items,
  onChangeItems,
  editingMarkupId,
  editingMarkupName,
  onChangeEditingMarkupName,
  savedMarkups,
  exportingMarkups = false,
  darkStudio,
  onSaveMarkup,
  onExportPng,
  onInsertToBvkt,
  onInsertToRender,
  onExitMarkupMode,
  onStartEditPassive,
  onDismissPassive,
  onEditSavedMarkup,
  onRenameSavedMarkup,
  onDeleteSavedMarkup,
  onBatchExportMarkups,
}: ViewportMarkupOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Tool & Rhino HUD settings
  const [tool, setTool] = useState<MarkupTool>("sketch");
  const [color, setColor] = useState<string>("#ef4444");
  const [strokeWidth, setStrokeWidth] = useState<number>(3.5);
  const [lineStyle, setLineStyle] = useState<MarkupLineStyle>("solid");
  const [useArrowhead, setUseArrowhead] = useState<boolean>(true);
  const [sketchArrowhead, setSketchArrowhead] = useState<boolean>(false);
  const [taperedSketch, setTaperedSketch] = useState<boolean>(true);
  const [textHasBg, setTextHasBg] = useState<boolean>(true);

  // Right-side Saved Markups Panel state
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    // Màn hẹp: danh sách che kín mô hình, để đóng sẵn, bấm nút bên phải mới mở
    () => !window.matchMedia(COMPACT_SCREEN).matches
  );
  const [selectedExportIds, setSelectedExportIds] = useState<string[]>([]);
  const [sidebarRenamingId, setSidebarRenamingId] = useState<string | null>(null);
  const [sidebarRenameDraft, setSidebarRenameDraft] = useState<string>("");

  // Keep selectedExportIds pruned if savedMarkups changes
  useEffect(() => {
    const validIds = new Set(savedMarkups.map((m) => m.id));
    setSelectedExportIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [savedMarkups]);

  const exportTargetMarkups = useMemo(() => {
    if (selectedExportIds.length === 0) return savedMarkups;
    const sel = new Set(selectedExportIds);
    return savedMarkups.filter((m) => sel.has(m.id));
  }, [savedMarkups, selectedExportIds]);

  const toggleSelectMarkupId = useCallback((id: string) => {
    setSelectedExportIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const commitSidebarRename = useCallback(() => {
    if (sidebarRenamingId && sidebarRenameDraft.trim()) {
      onRenameSavedMarkup(sidebarRenamingId, sidebarRenameDraft.trim());
    }
    setSidebarRenamingId(null);
    setSidebarRenameDraft("");
  }, [sidebarRenamingId, sidebarRenameDraft, onRenameSavedMarkup]);

  // Undo / Redo history stacks (paired with refs so event handlers never call parent setState inside state updaters)
  const [undoStack, setUndoStack] = useState<MarkupItem[][]>([]);
  const [redoStack, setRedoStack] = useState<MarkupItem[][]>([]);
  const undoStackRef = useRef<MarkupItem[][]>([]);
  const redoStackRef = useRef<MarkupItem[][]>([]);

  // Transient interactive state
  const [inProgressItem, setInProgressItem] = useState<MarkupItem | null>(null);
  const [polylineCursor, setPolylineCursor] = useState<MarkupPoint | null>(null);
  const [hoveredEraseId, setHoveredEraseId] = useState<string | null>(null);
  const [pendingText, setPendingText] = useState<PendingTextDraft | null>(null);
  const [draggingText, setDraggingText] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const isPointerDrawingRef = useRef(false);
  const lastSketchPointRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Reset undo/redo when switching editing session
  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setUndoStack([]);
    setRedoStack([]);
    setInProgressItem(null);
    setPolylineCursor(null);
    setHoveredEraseId(null);
    setPendingText(null);
    setDraggingText(null);
  }, [isEditing, editingMarkupId]);

  const commitItemsWithHistory = useCallback(
    (next: MarkupItem[]) => {
      const nextUndo = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), itemsRef.current];
      undoStackRef.current = nextUndo;
      redoStackRef.current = [];
      setUndoStack(nextUndo);
      setRedoStack([]);
      onChangeItems(next);
    },
    [onChangeItems]
  );

  const handleUndo = useCallback(() => {
    if (inProgressItem && inProgressItem.kind === "polyline") {
      if (inProgressItem.points.length > 1) {
        setInProgressItem({
          ...inProgressItem,
          points: inProgressItem.points.slice(0, -1),
        });
      } else {
        setInProgressItem(null);
        setPolylineCursor(null);
      }
      return;
    }
    const currentUndo = undoStackRef.current;
    if (currentUndo.length === 0) return;
    const previous = currentUndo[currentUndo.length - 1];
    const nextUndo = currentUndo.slice(0, -1);
    const nextRedo = [...redoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), itemsRef.current];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    onChangeItems(previous);
  }, [inProgressItem, onChangeItems]);

  const handleRedo = useCallback(() => {
    const currentRedo = redoStackRef.current;
    if (currentRedo.length === 0) return;
    const next = currentRedo[currentRedo.length - 1];
    const nextRedo = currentRedo.slice(0, -1);
    const nextUndo = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), itemsRef.current];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    onChangeItems(next);
  }, [onChangeItems]);

  const finishPolyline = useCallback(() => {
    if (inProgressItem && inProgressItem.kind === "polyline") {
      if (inProgressItem.points.length >= 2) {
        commitItemsWithHistory([...itemsRef.current, inProgressItem]);
      }
      setInProgressItem(null);
      setPolylineCursor(null);
    }
  }, [inProgressItem, commitItemsWithHistory]);

  // Finish any pending polyline when switching tools
  const selectTool = useCallback(
    (nextTool: MarkupTool) => {
      if (inProgressItem && inProgressItem.kind === "polyline") {
        finishPolyline();
      }
      setHoveredEraseId(null);
      setTool(nextTool);
    },
    [inProgressItem, finishPolyline]
  );

  // Keyboard shortcuts inside Markup editing mode
  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "Enter" && inProgressItem?.kind === "polyline") {
        e.preventDefault();
        finishPolyline();
      } else if (e.key === "Escape") {
        if (pendingText) {
          e.preventDefault();
          e.stopPropagation();
          setPendingText(null);
        } else if (inProgressItem?.kind === "polyline") {
          e.preventDefault();
          e.stopPropagation();
          finishPolyline();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isEditing, handleUndo, handleRedo, inProgressItem, finishPolyline, pendingText]);

  // Render canvas whenever items, transient state, or viewport size change
  const displayedItems = isEditing
    ? items
    : passiveMarkup && passiveMarkup.visible
    ? passiveMarkup.items
    : [];

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (displayedItems.length > 0 || inProgressItem) {
      renderMarkupItemsToCanvas(ctx, w, h, displayedItems, {
        hoveredEraseId: isEditing && tool === "eraser" ? hoveredEraseId : null,
        selectedTextId: draggingText?.id ?? null,
        inProgressItem: isEditing ? inProgressItem : null,
        polylineCursor: isEditing ? polylineCursor : null,
      });
    }
    ctx.restore();
  }, [
    displayedItems,
    inProgressItem,
    isEditing,
    tool,
    hoveredEraseId,
    draggingText,
    polylineCursor,
  ]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      drawCanvas();
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [drawCanvas]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): MarkupPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(rect.height, 1)));
    return { x, y };
  };

  const findTopmostHitItem = (nx: number, ny: number): MarkupItem | null => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return null;
    const ctx = canvas.getContext("2d");
    const w = container.clientWidth;
    const h = container.clientHeight;
    for (let i = items.length - 1; i >= 0; i--) {
      if (hitTestMarkupItem(ctx, items[i], nx, ny, w, h, 13)) {
        return items[i];
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isEditing || e.button !== 0) return;
    const pt = getNormalizedPoint(e);
    const rect = e.currentTarget.getBoundingClientRect();

    // Commit open text draft if user clicks elsewhere on canvas
    if (pendingText) {
      commitPendingText();
      return;
    }

    if (tool === "eraser") {
      e.currentTarget.setPointerCapture(e.pointerId);
      isPointerDrawingRef.current = true;
      const hit = findTopmostHitItem(pt.x, pt.y);
      if (hit) {
        commitItemsWithHistory(items.filter((it) => it.id !== hit.id));
        setHoveredEraseId(null);
      }
      return;
    }

    if (tool === "text") {
      // Check if clicking an existing text annotation to drag it
      const hit = findTopmostHitItem(pt.x, pt.y);
      if (hit && hit.kind === "text") {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraggingText({
          id: hit.id,
          offsetX: pt.x - hit.position.x,
          offsetY: pt.y - hit.position.y,
        });
        return;
      }
      // Open inline text input right where user clicked
      setPendingText({
        id: null,
        x: Math.min(0.84, Math.max(0.02, pt.x)),
        y: Math.min(0.82, Math.max(0.05, pt.y)),
        text: "",
      });
      return;
    }

    if (tool === "polyline") {
      const id = `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (!inProgressItem || inProgressItem.kind !== "polyline") {
        setInProgressItem({
          id,
          kind: "polyline",
          color,
          strokeWidth,
          lineStyle,
          arrowhead: useArrowhead,
          points: [pt],
        });
        setPolylineCursor(pt);
      } else {
        const lastPt = inProgressItem.points[inProgressItem.points.length - 1];
        const nextPt = e.shiftKey
          ? snapAnglePoint(lastPt, pt, rect.width, rect.height)
          : pt;
        setInProgressItem({
          ...inProgressItem,
          points: [...inProgressItem.points, nextPt],
        });
        setPolylineCursor(nextPt);
      }
      return;
    }

    // Freehand / Drag shape tools
    e.currentTarget.setPointerCapture(e.pointerId);
    isPointerDrawingRef.current = true;
    const id = `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (tool === "sketch") {
      const p = e.pressure && e.pressure > 0 && e.pressure !== 0.5 ? e.pressure : 0.72;
      lastSketchPointRef.current = { x: pt.x * rect.width, y: pt.y * rect.height, t: performance.now() };
      setInProgressItem({
        id,
        kind: "sketch",
        color,
        strokeWidth,
        lineStyle,
        tapered: taperedSketch,
        arrowhead: sketchArrowhead,
        points: [{ x: pt.x, y: pt.y, p }],
      });
    } else if (tool === "arrow") {
      setInProgressItem({
        id,
        kind: "arrow",
        color,
        strokeWidth,
        lineStyle,
        arrowhead: useArrowhead,
        start: pt,
        end: pt,
      });
    } else if (tool === "rect") {
      setInProgressItem({
        id,
        kind: "rect",
        color,
        strokeWidth,
        lineStyle,
        start: pt,
        end: pt,
      });
    } else if (tool === "ellipse") {
      setInProgressItem({
        id,
        kind: "ellipse",
        color,
        strokeWidth,
        lineStyle,
        start: pt,
        end: pt,
      });
    } else if (tool === "cloud") {
      setInProgressItem({
        id,
        kind: "cloud",
        color,
        strokeWidth,
        lineStyle,
        start: pt,
        end: pt,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isEditing) return;
    const pt = getNormalizedPoint(e);
    const rect = e.currentTarget.getBoundingClientRect();

    if (draggingText) {
      const nextX = Math.max(0.01, Math.min(0.92, pt.x - draggingText.offsetX));
      const nextY = Math.max(0.02, Math.min(0.92, pt.y - draggingText.offsetY));
      onChangeItems(
        items.map((it) =>
          it.id === draggingText.id && it.kind === "text"
            ? { ...it, position: { x: nextX, y: nextY } }
            : it
        )
      );
      return;
    }

    if (tool === "eraser") {
      const hit = findTopmostHitItem(pt.x, pt.y);
      if (isPointerDrawingRef.current && hit) {
        commitItemsWithHistory(items.filter((it) => it.id !== hit.id));
        setHoveredEraseId(null);
      } else {
        setHoveredEraseId(hit ? hit.id : null);
      }
      return;
    }

    if (tool === "polyline" && inProgressItem && inProgressItem.kind === "polyline") {
      const lastPt = inProgressItem.points[inProgressItem.points.length - 1];
      setPolylineCursor(
        e.shiftKey ? snapAnglePoint(lastPt, pt, rect.width, rect.height) : pt
      );
      return;
    }

    if (!isPointerDrawingRef.current || !inProgressItem) return;

    if (inProgressItem.kind === "sketch") {
      const px = pt.x * rect.width;
      const py = pt.y * rect.height;
      const now = performance.now();
      const prev = lastSketchPointRef.current;
      if (prev && Math.hypot(px - prev.x, py - prev.y) < 2.2) {
        return; // Avoid excessive duplicate samples
      }
      // Compute natural velocity-based pressure when using mouse (real stylus keeps e.pressure)
      let pressure = 0.72;
      if (e.pointerType === "pen" && e.pressure > 0) {
        pressure = Math.max(0.25, Math.min(1, e.pressure));
      } else if (prev) {
        const dist = Math.hypot(px - prev.x, py - prev.y);
        const dt = Math.max(4, now - prev.t);
        const speed = dist / dt; // px/ms
        pressure = Math.max(0.32, Math.min(1, 1.05 - speed * 0.38));
      }
      lastSketchPointRef.current = { x: px, y: py, t: now };
      setInProgressItem({
        ...inProgressItem,
        points: [...inProgressItem.points, { x: pt.x, y: pt.y, p: pressure }],
      });
    } else if (inProgressItem.kind === "arrow") {
      const endPt = e.shiftKey
        ? snapAnglePoint(inProgressItem.start, pt, rect.width, rect.height)
        : pt;
      setInProgressItem({ ...inProgressItem, end: endPt });
    } else if (
      inProgressItem.kind === "rect" ||
      inProgressItem.kind === "ellipse" ||
      inProgressItem.kind === "cloud"
    ) {
      const endPt = e.shiftKey
        ? snapSquarePoint(inProgressItem.start, pt, rect.width, rect.height)
        : pt;
      setInProgressItem({ ...inProgressItem, end: endPt });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isEditing) return;

    if (draggingText) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      setDraggingText(null);
      return;
    }

    if (tool === "eraser") {
      isPointerDrawingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      return;
    }

    if (tool === "polyline") return;

    if (!isPointerDrawingRef.current || !inProgressItem) return;
    isPointerDrawingRef.current = false;
    lastSketchPointRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const rect = e.currentTarget.getBoundingClientRect();
    // Ignore microscopic accidental clicks on drag shapes
    if (
      inProgressItem.kind === "arrow" ||
      inProgressItem.kind === "rect" ||
      inProgressItem.kind === "ellipse" ||
      inProgressItem.kind === "cloud"
    ) {
      const distPx = Math.hypot(
        (inProgressItem.end.x - inProgressItem.start.x) * rect.width,
        (inProgressItem.end.y - inProgressItem.start.y) * rect.height
      );
      if (distPx < 6) {
        setInProgressItem(null);
        return;
      }
    }

    commitItemsWithHistory([...items, inProgressItem]);
    setInProgressItem(null);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isEditing) return;
    if (tool === "polyline" && inProgressItem && inProgressItem.kind === "polyline") {
      // Remove duplicate last point added by the second click of dblclick
      const pts =
        inProgressItem.points.length >= 3
          ? inProgressItem.points.slice(0, -1)
          : inProgressItem.points;
      if (pts.length >= 2) {
        commitItemsWithHistory([...items, { ...inProgressItem, points: pts }]);
      }
      setInProgressItem(null);
      setPolylineCursor(null);
      return;
    }

    // Double-click any text note to edit it inline
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const ny = (e.clientY - rect.top) / Math.max(rect.height, 1);
    const hit = findTopmostHitItem(nx, ny);
    if (hit && hit.kind === "text") {
      setPendingText({
        id: hit.id,
        x: hit.position.x,
        y: hit.position.y,
        text: hit.text,
      });
    }
  };

  const commitPendingText = () => {
    if (!pendingText) return;
    const trimmed = pendingText.text.trim();
    if (!trimmed) {
      if (pendingText.id) {
        commitItemsWithHistory(items.filter((it) => it.id !== pendingText.id));
      }
      setPendingText(null);
      return;
    }

    const baseFontSize = Math.round(14 + strokeWidth * 2.1);
    if (pendingText.id) {
      commitItemsWithHistory(
        items.map((it) =>
          it.id === pendingText.id && it.kind === "text"
            ? { ...it, text: trimmed, color, fontSize: baseFontSize, hasBackground: textHasBg }
            : it
        )
      );
    } else {
      const newText: MarkupTextItem = {
        id: `mk-txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind: "text",
        color,
        strokeWidth,
        lineStyle: "solid",
        position: { x: pendingText.x, y: pendingText.y },
        text: trimmed,
        fontSize: baseFontSize,
        hasBackground: textHasBg,
      };
      commitItemsWithHistory([...items, newText]);
    }
    setPendingText(null);
  };

  const hasVisibleOverlay = isEditing || Boolean(passiveMarkup && passiveMarkup.visible);
  if (!hasVisibleOverlay) return null;

  const surfaceCls = "bg-surface border-line text-ink";
  const subtleCls = "bg-surface-subtle text-ink-secondary";
  const mutedCls = "text-ink-muted";
  const dividerCls = "bg-line";

  const cursorClass = !isEditing
    ? "pointer-events-none"
    : tool === "eraser"
    ? "cursor-cell"
    : tool === "text"
    ? draggingText
      ? "cursor-grabbing"
      : "cursor-text"
    : "cursor-crosshair";

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 z-20 ${isEditing ? "pointer-events-auto" : "pointer-events-none"}`}
    >
      {/* Subtle Rhino active viewport lock frame */}
      {isEditing && (
        <div className="pointer-events-none absolute inset-0 ring-[3px] ring-inset ring-accent" />
      )}

      {/* Vector Markup Drawing Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        className={`w-full h-full block touch-none select-none ${cursorClass}`}
      />

      {/* Inline Floating Text Editor when placing/editing Text annotation */}
      {isEditing && pendingText && (
        <div
          className={`absolute z-30 rounded-[10px] border shadow-modal p-2 w-64 ${surfaceCls}`}
          style={{
            left: `calc(${(pendingText.x * 100).toFixed(2)}% )`,
            top: `calc(${(pendingText.y * 100).toFixed(2)}% )`,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <textarea
            autoFocus
            rows={2}
            value={pendingText.text}
            onChange={(e) => setPendingText({ ...pendingText, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                commitPendingText();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setPendingText(null);
              }
            }}
            placeholder="Nhập ghi chú trên bản vẽ 3D..."
            className={`w-full px-2 py-1.5 text-xs rounded-lg border outline-none resize-none bg-surface-sunken border-line-strong text-ink placeholder:text-ink-muted focus:border-accent`}
          />
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className={`text-xs ${mutedCls}`}>Enter lưu · Shift+Enter xuống dòng</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPendingText(null)}
                className="btn btn-sm btn-bare"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={commitPendingText}
                className="btn btn-sm btn-main"
              >
                Đặt chữ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Passive Saved Markup Banner (when viewing a restored Named Markup View in Orbit/Inspect mode) */}
      {!isEditing && passiveMarkup && passiveMarkup.visible && (
        <div className="pointer-events-auto absolute top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-[12px] border border-line pl-3.5 pr-1.5 py-1.5 shadow-float text-xs max-w-[92vw] flex-wrap justify-center bg-surface text-ink">
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <PenTool className="w-3.5 h-3.5" />
            {passiveMarkup.name}
          </span>
          <span className="text-xs text-ink-muted">
            ({passiveMarkup.items.length} nét · Xoay 3D để thoát góc Note)
          </span>
          {onStartEditPassive && (
            <button
              type="button"
              onClick={() => onStartEditPassive(passiveMarkup)}
              className="btn btn-sm btn-main"
            >
              Chỉnh sửa nét
            </button>
          )}
          <button
            type="button"
            onClick={onExportPng}
            className="btn btn-sm btn-bare"
          >
            <Download />
            PNG
          </button>
          {onDismissPassive && (
            <button
              type="button"
              onClick={onDismissPassive}
              className="btn btn-sm btn-bare btn-icon"
              title="Ẩn lớp ghi chú này"
            >
              <X />
            </button>
          )}
        </div>
      )}

      {/* Top Active Note Lock & Save Bar (shifts cleanly clear of right-side panel) */}
      {isEditing && (
        <div
          className={`pointer-events-none absolute top-3 left-0 right-0 z-30 flex justify-center px-3 ${
            sidebarOpen ? "lg:pr-[312px]" : ""
          }`}
        >
          <div
            className={`pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-[12px] border pl-3.5 pr-1.5 max-sm:px-3 py-1.5 shadow-float max-w-full ${surfaceCls}`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink shrink-0">
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Đang ghi chú · góc nhìn đã khoá</span>
              <span className="sm:hidden">Ghi chú</span>
            </div>

            <div className={`hidden sm:block w-px h-4 ${dividerCls}`} />

            <input
              type="text"
              value={editingMarkupName}
              onChange={(e) => onChangeEditingMarkupName(e.target.value)}
              placeholder="Tên góc ghi chú..."
              aria-label="Tên góc ghi chú"
              className="field flex-1 sm:flex-none !w-36 sm:!w-48 !min-h-[34px] max-lg:!min-h-[42px]"
            />

            <button
              type="button"
              onClick={onSaveMarkup}
              disabled={items.length === 0}
              className="btn btn-main"
              title="Lưu góc nhìn & toàn bộ nét ghi chú vào bảng bên phải"
            >
              <BookmarkCheck />
              {editingMarkupId ? "Cập nhật" : "Lưu góc ghi chú"}
            </button>

            <button
              type="button"
              onClick={onExportPng}
              className="btn btn-bare"
              title="Xuất ảnh chụp 3D kèm nét ghi chú hiện tại (.PNG)"
            >
              <Download />
              PNG
            </button>

            {onInsertToBvkt && (
              <button
                type="button"
                onClick={onInsertToBvkt}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-ink transition-tactile whitespace-nowrap"
                title="Chèn ảnh 3D có ghi chú hiện tại vào mục Bản vẽ kỹ thuật (BVKT)"
              >
                <FileImage className="w-3.5 h-3.5" />
                Chèn BVKT
              </button>
            )}

            {onInsertToRender && (
              <button
                type="button"
                onClick={onInsertToRender}
                className={`hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${subtleCls} hover:opacity-90`}
                title="Thêm ảnh 3D kèm ghi chú hiện tại vào mục Ảnh Render dự án"
              >
                + Render
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                finishPolyline();
                onExitMarkupMode();
              }}
              className="btn btn-line"
              title="Thoát ghi chú và mở khóa xoay 3D"
            >
              <X />
              Thoát
            </button>
          </div>
        </div>
      )}

      {/* Right-Side Saved Markups Panel (Selection + Batch Export PDF / PNG / BVKT) */}
      {isEditing && (
        sidebarOpen ? (
          <aside
            onPointerDown={(e) => e.stopPropagation()}
            className={`pointer-events-auto absolute top-3 bottom-4 right-4 z-30 w-[288px] max-w-[calc(100vw-32px)] rounded-[12px] border shadow-float flex flex-col overflow-hidden ${surfaceCls}`}
          >
            {/* Panel Header */}
            <div
              className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b shrink-0 border-line`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <BookmarkCheck className="w-4 h-4 text-ink-muted shrink-0" />
                <span className="text-[13.5px] font-semibold truncate">
                  Ghi chú đã lưu ({savedMarkups.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Thu gọn danh sách ghi chú"
                className={`w-8 h-8 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-lg transition-colors ${mutedCls} hover:text-ink`}
                title="Thu gọn bảng danh sách ghi chú"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Selection Controls Row */}
            {savedMarkups.length > 0 && (
              <div
                className={`flex items-center justify-between gap-2 px-3.5 py-1.5 border-b text-xs shrink-0 bg-surface-subtle border-line`}
              >
                <span className={mutedCls}>
                  {selectedExportIds.length > 0
                    ? `Đã chọn ${selectedExportIds.length}/${savedMarkups.length}`
                    : `Tất cả (${savedMarkups.length} góc)`}
                </span>
                <div className="flex items-center gap-2">
                  {selectedExportIds.length < savedMarkups.length ? (
                    <button
                      type="button"
                      onClick={() => setSelectedExportIds(savedMarkups.map((m) => m.id))}
                      className="font-semibold text-accent hover:underline"
                    >
                      Chọn hết
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedExportIds([])}
                      className="font-semibold text-ink-secondary hover:text-danger"
                    >
                      Bỏ chọn
                    </button>
                  )}
                  {selectedExportIds.length > 0 && selectedExportIds.length < savedMarkups.length && (
                    <button
                      type="button"
                      onClick={() => setSelectedExportIds([])}
                      className="font-medium text-ink-muted hover:text-danger"
                    >
                      Xóa chọn
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Scrollable Saved Markup Cards */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {savedMarkups.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-3 py-8">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center mb-2.5 bg-track text-ink-muted`}
                  >
                    <PenTool className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold mb-1">Chưa lưu góc ghi chú nào</p>
                  <p className={`text-xs leading-relaxed ${mutedCls}`}>
                    Vẽ ghi chú trực tiếp trên mô hình rồi bấm{" "}
                    <strong className="text-ink">Lưu góc ghi chú</strong>. Các góc đã lưu sẽ hiện tại đây để chọn và xuất hàng loạt ra PDF hoặc Hình ảnh.
                  </p>
                </div>
              ) : (
                savedMarkups.map((mk) => {
                  const isChecked = selectedExportIds.includes(mk.id);
                  const isCurrentEdit = editingMarkupId === mk.id;
                  const isRenaming = sidebarRenamingId === mk.id;
                  return (
                    <div
                      key={mk.id}
                      className={`rounded-xl border p-2 transition-colors ${
                        isCurrentEdit
                          ? "border-accent bg-accent-soft"
                          : isChecked
                          ? "border-accent-border bg-accent-soft"
                          : "border-line bg-surface hover:border-line-strong"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectMarkupId(mk.id)}
                          className="mt-1 w-3.5 h-3.5 rounded accent-[var(--accent-primary)] cursor-pointer shrink-0"
                          title="Chọn góc ghi chú này để xuất"
                        />

                        <button
                          type="button"
                          onClick={() => onEditSavedMarkup(mk)}
                          className="w-16 h-11 rounded-lg overflow-hidden border border-line bg-surface-subtle shrink-0 flex items-center justify-center hover:ring-2 hover:ring-accent transition-all"
                          title="Mở & sửa lại góc ghi chú này"
                        >
                          {mk.thumbnailDataUrl ? (
                            <img
                              src={mk.thumbnailDataUrl}
                              alt={mk.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <PenTool className="w-4 h-4 text-ink-muted" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                commitSidebarRename();
                              }}
                              className="flex items-center gap-1"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={sidebarRenameDraft}
                                onChange={(e) => setSidebarRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") {
                                    e.stopPropagation();
                                    setSidebarRenamingId(null);
                                  }
                                }}
                                className={`flex-1 min-w-0 px-1.5 py-0.5 text-xs rounded border outline-none bg-surface-sunken border-line-strong text-ink placeholder:text-ink-muted focus:border-accent`}
                              />
                              <button
                                type="submit"
                                className="p-0.5 rounded bg-success text-on-success"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onEditSavedMarkup(mk)}
                              className="w-full text-left"
                              title="Click để quay lại & chỉnh sửa góc ghi chú này"
                            >
                              <div className="text-xs font-semibold truncate flex items-center gap-1">
                                <span className="truncate">{mk.name}</span>
                              </div>
                              <div className={`text-xs mt-0.5 flex items-center gap-1.5 ${mutedCls}`}>
                                <span>{mk.items.length} nét</span>
                                <span>·</span>
                                <span>
                                  {new Date(mk.updatedAt).toLocaleTimeString("vi-VN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                                {isCurrentEdit && (
                                  <span className="px-1 py-0.2 rounded bg-accent-soft text-ink font-semibold text-xs">
                                    Đang mở
                                  </span>
                                )}
                              </div>
                            </button>
                          )}

                          <div className="mt-1.5 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onBatchExportMarkups("png", [mk])}
                              disabled={exportingMarkups}
                              aria-label="Tải ảnh PNG"
                              className={`w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded transition-colors ${mutedCls} hover:text-ink`}
                              title="Tải ảnh PNG của góc này"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSidebarRenamingId(mk.id);
                                setSidebarRenameDraft(mk.name);
                              }}
                              aria-label="Đổi tên"
                              className={`w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded transition-colors ${mutedCls} hover:text-ink`}
                              title="Đổi tên"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSavedMarkup(mk.id)}
                              aria-label="Xóa ghi chú"
                              className={`w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded transition-colors ${mutedCls} hover:text-danger`}
                              title="Xóa góc ghi chú"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Panel Footer: Unlock to Rotate New View + Batch Export PDF / PNG / BVKT */}
            <div
              className={`p-3 border-t space-y-2 shrink-0 bg-surface border-line`}
            >
              <button
                type="button"
                onClick={() => {
                  finishPolyline();
                  onExitMarkupMode();
                }}
                className="btn btn-line w-full"
                title="Mở khóa camera để xoay mô hình sang góc nhìn mới rồi vẽ ghi chú tiếp"
              >
                <Move3D />
                Xoay 3D chọn góc mới
              </button>

              <div className="pt-1 border-t border-line">
                <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
                  <span className={mutedCls}>
                    {selectedExportIds.length > 0
                      ? `Xuất mục đã chọn (${exportTargetMarkups.length})`
                      : `Xuất tất cả (${savedMarkups.length})`}
                  </span>
                  {exportingMarkups && (
                    <span className="inline-flex items-center gap-1 text-ink-secondary text-xs">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Đang xuất...
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={savedMarkups.length === 0 || exportingMarkups}
                    onClick={() => onBatchExportMarkups("pdf", exportTargetMarkups)}
                    className="btn btn-main !px-2"
                    title="Xuất các góc ghi chú đã chọn (hoặc tất cả) thành 1 file PDF A4 nhiều trang"
                  >
                    <FileDown />
                    Xuất PDF
                  </button>
                  <button
                    type="button"
                    disabled={savedMarkups.length === 0 || exportingMarkups}
                    onClick={() => onBatchExportMarkups("png", exportTargetMarkups)}
                    className="btn btn-line !px-2"
                    title="Tải về các ảnh PNG chất lượng cao cho những góc ghi chú đã chọn (hoặc tất cả)"
                  >
                    <Download />
                    Hình ảnh
                  </button>
                </div>

                {onInsertToBvkt && (
                  <button
                    type="button"
                    disabled={savedMarkups.length === 0 || exportingMarkups}
                    onClick={() => onBatchExportMarkups("bvkt", exportTargetMarkups)}
                    className="mt-1.5 w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-accent-soft hover:opacity-90 text-accent border border-accent-border disabled:opacity-40 transition-tactile"
                    title="Chèn hàng loạt các góc ghi chú đã chọn (hoặc tất cả) vào mục Bản vẽ kỹ thuật (BVKT)"
                  >
                    <FileImage className="w-3.5 h-3.5" />
                    Chèn vào BVKT ({exportTargetMarkups.length})
                  </button>
                )}
              </div>
            </div>
          </aside>
        ) : (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setSidebarOpen(true)}
            className={`pointer-events-auto absolute top-3 max-xl:top-[72px] max-sm:top-[124px] right-4 z-30 flex items-center gap-1.5 px-3 h-9 max-lg:h-10 rounded-[10px] border shadow-float text-xs font-semibold transition-colors ${surfaceCls}`}
            title="Mở bảng danh sách ghi chú đã lưu & Xuất PDF / Hình ảnh"
          >
            <ChevronLeft className="w-4 h-4 text-ink-muted" />
            <BookmarkCheck className="w-4 h-4 text-ink-muted" />
            <span>Đã lưu ({savedMarkups.length})</span>
          </button>
        )
      )}

      {/* Note Floating HUD (Bottom-Centered, clears right-side panel cleanly) */}
      {isEditing && (
        <div
          className={`pointer-events-none absolute bottom-4 left-0 right-0 z-30 flex flex-col items-center gap-1.5 px-3 ${
            sidebarOpen ? "lg:pr-[312px]" : ""
          }`}
        >
          <div className="w-[min(900px,100%)] flex flex-col items-center gap-1.5">
          {/* Main Note HUD Bar */}
          <div
            className={`pointer-events-auto w-full rounded-[12px] border px-3 max-sm:px-2 py-2 shadow-float flex flex-col max-sm:flex-row max-sm:flex-wrap max-sm:items-center max-sm:justify-between gap-2 max-sm:gap-1.5 ${surfaceCls}`}
          >
            {/* Row 1: Drawing Tools + Undo/Redo/Clear */}
            <div className="flex flex-wrap items-center justify-between gap-2 max-sm:contents">
              <div role="group" aria-label="Kiểu ghi chú" className="flex flex-wrap items-center gap-1 max-sm:w-full max-sm:grid max-sm:grid-cols-7">
                {(
                  [
                    { id: "sketch", label: "Vẽ tay", icon: PenTool, title: "Vẽ nét tự do" },
                    { id: "arrow", label: "Mũi tên", icon: ArrowUpRight, title: "Đoạn thẳng / Mũi tên chỉ dẫn (giữ Shift khóa 45°)" },
                    { id: "rect", label: "Khung", icon: Square, title: "Khoanh vùng chữ nhật (giữ Shift để vẽ vuông)" },
                    { id: "ellipse", label: "Tròn", icon: Circle, title: "Khoanh vùng tròn / elip (giữ Shift để vẽ tròn)" },
                    { id: "cloud", label: "Mây", icon: Cloud, title: "Khoanh mây vị trí cần chỉnh sửa" },
                    { id: "text", label: "Chữ", icon: Type, title: "Đặt ghi chú chữ · Kéo để di chuyển · Double-click để sửa" },
                    { id: "eraser", label: "Tẩy", icon: Eraser, title: "Click hoặc quét qua nét/chữ để xóa trực tiếp" },
                  ] as { id: MarkupTool; label: string; icon: React.ComponentType<{ className?: string }>; title: string }[]
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTool(item.id)}
                      title={item.title}
                      aria-pressed={active}
                      className={`flex items-center justify-center gap-1.5 px-2.5 h-[34px] max-lg:h-[42px] max-sm:h-[50px] max-sm:flex-col max-sm:gap-1 max-sm:px-0 rounded-[7px] text-xs max-sm:leading-none font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? "bg-accent text-accent-ink"
                          : "text-ink-secondary hover:bg-surface-hover hover:text-ink"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1 max-sm:order-2">
                <button
                  type="button"
                  aria-label="Hoàn tác"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0 && !inProgressItem}
                  className={`w-8 h-8 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-[7px] text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors disabled:opacity-35`}
                  title="Hoàn tác (Ctrl+Z)"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Làm lại"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  className={`w-8 h-8 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-[7px] text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors disabled:opacity-35`}
                  title="Làm lại (Ctrl+Shift+Z)"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (items.length > 0) commitItemsWithHistory([]);
                    setInProgressItem(null);
                    setPolylineCursor(null);
                  }}
                  disabled={items.length === 0}
                  aria-label="Xóa hết nét đang vẽ"
                  className="flex items-center justify-center gap-1 px-2 h-8 max-lg:h-10 max-sm:w-10 rounded-[7px] text-xs font-medium text-danger hover:bg-danger-soft disabled:opacity-35 transition-colors"
                  title="Xóa toàn bộ nét đang vẽ"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Xóa hết</span>
                </button>
              </div>
            </div>

            {/* Row 2: Rhino Properties (Color, Thickness Slider, Linetype, Tool Modifiers) */}
            <div className="flex flex-wrap items-center justify-between gap-3 max-lg:gap-2 pt-1.5 border-t border-line text-xs max-sm:contents">
              {/* Color Swatches + Custom Color */}
              <div role="group" aria-label="Màu nét" className="flex items-center max-sm:order-1 max-sm:w-full max-sm:justify-between">
                {MARKUP_COLOR_PRESETS.map((c) => {
                  const selected = color.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setColor(c.hex)}
                      title={c.label}
                      aria-label={`Màu ${c.label}`}
                      aria-pressed={selected}
                      className="group w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded-full"
                    >
                      <span
                        className={`w-5 h-5 max-lg:w-6 max-lg:h-6 rounded-full border transition-transform ${
                          selected
                            ? "scale-110 ring-2 ring-offset-2 ring-accent ring-offset-surface border-transparent"
                            : "border-line-strong group-hover:scale-110"
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    </button>
                  );
                })}
                <label
                  className={`relative ml-1 w-5 h-5 max-lg:w-7 max-lg:h-7 rounded-full border overflow-hidden cursor-pointer flex items-center justify-center text-xs font-bold border-line-strong bg-surface text-ink`}
                  title="Chọn màu tùy chỉnh"
                >
                  +
                  <input
                    aria-label="Chọn màu khác"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
              </div>

              {/* Thickness Slider (Rhino Size) */}
              <div className="flex items-center gap-2 max-lg:h-10 max-sm:order-2">
                <span className={`text-xs font-medium whitespace-nowrap ${mutedCls}`}>Cỡ nét</span>
                <input
                  aria-label="Cỡ nét"
                  type="range"
                  min={1.5}
                  max={10}
                  step={0.5}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-20 sm:w-24 accent-[var(--accent-primary)] cursor-pointer"
                />
                <span className="tabular-nums text-xs w-7 text-right font-semibold">
                  {strokeWidth.toFixed(1)}
                </span>
              </div>

              {/* Linetype Control */}
              {tool !== "text" && tool !== "eraser" && (
                <div
                  role="group"
                  aria-label="Kiểu nét"
                  className="seg max-sm:order-3"
                >
                  {(
                    [
                      { id: "solid", label: "Nét liền" },
                      { id: "dashed", label: "Nét đứt" },
                      { id: "dotted", label: "Chấm" },
                    ] as { id: MarkupLineStyle; label: string }[]
                  ).map((ls) => (
                    <button
                      key={ls.id}
                      type="button"
                      onClick={() => setLineStyle(ls.id)}
                      aria-pressed={lineStyle === ls.id}
                      className={lineStyle === ls.id ? "picked" : ""}
                    >
                      {ls.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Context-sensitive Rhino Modifiers */}
              <div className="flex items-center gap-1.5 max-sm:order-3">
                {tool === "sketch" && (
                  <>
                    <button
                      type="button"
                      onClick={() => setTaperedSketch((v) => !v)}
                      className={`px-2.5 h-[34px] max-lg:h-[42px] rounded-[7px] text-xs font-medium border whitespace-nowrap transition-colors ${
                        taperedSketch
                          ? "bg-accent-soft border-accent-border text-ink"
                          : "border-line-strong text-ink-secondary hover:text-ink"
                      }`}
                      title="Nét vẽ thanh đậm tự nhiên theo tốc độ / áp lực bút (Tapered)"
                    >
                      Nét thon
                    </button>
                    <button
                      type="button"
                      onClick={() => setSketchArrowhead((v) => !v)}
                      className={`px-2.5 h-[34px] max-lg:h-[42px] rounded-[7px] text-xs font-medium border whitespace-nowrap transition-colors ${
                        sketchArrowhead
                          ? "bg-accent-soft border-accent-border text-ink"
                          : "border-line-strong text-ink-secondary hover:text-ink"
                      }`}
                      title="Tự gắn đầu mũi tên ở cuối nét vẽ tay"
                    >
                      Mũi tên cuối
                    </button>
                  </>
                )}

                {tool === "arrow" && (
                  <button
                    type="button"
                    onClick={() => setUseArrowhead((v) => !v)}
                    className={`px-2.5 h-[34px] max-lg:h-[42px] rounded-[7px] text-xs font-medium border whitespace-nowrap transition-colors ${
                      useArrowhead
                        ? "bg-accent-soft border-accent-border text-ink"
                          : "border-line-strong text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Đầu mũi tên: {useArrowhead ? "Bật" : "Tắt"}
                  </button>
                )}

                {tool === "text" && (
                  <button
                    type="button"
                    onClick={() => setTextHasBg((v) => !v)}
                    className={`px-2.5 h-[34px] max-lg:h-[42px] rounded-[7px] text-xs font-medium border whitespace-nowrap transition-colors ${
                      textHasBg
                        ? "bg-accent-soft border-accent-border text-ink"
                          : "border-line-strong text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Khung nền chữ: {textHasBg ? "Bật" : "Tắt"}
                  </button>
                )}
              </div>
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Rhino-Style Saved Markups Panel (Drawer sitting neatly above Bottom Dock) */
/* -------------------------------------------------------------------------- */

interface SavedMarkupsDrawerProps {
  markups: SavedViewportMarkup[];
  activeMarkupId: string | null;
  exportingMarkups?: boolean;
  darkStudio: boolean;
  onClose: () => void;
  onCreateNewMarkup: () => void;
  onRestoreMarkup: (markup: SavedViewportMarkup) => void;
  onEditMarkup: (markup: SavedViewportMarkup) => void;
  onToggleVisibility: (markupId: string) => void;
  onRenameMarkup: (markupId: string, nextName: string) => void;
  onDeleteMarkup: (markupId: string) => void;
  onExportMarkupPng: (markup: SavedViewportMarkup) => void;
  onInsertMarkupToBvkt?: (markup: SavedViewportMarkup) => void;
  onBatchExportMarkups: (
    format: "pdf" | "png" | "bvkt",
    targets: SavedViewportMarkup[]
  ) => void;
}

export function SavedMarkupsDrawer({
  markups,
  activeMarkupId,
  exportingMarkups = false,
  darkStudio,
  onClose,
  onCreateNewMarkup,
  onRestoreMarkup,
  onEditMarkup,
  onToggleVisibility,
  onRenameMarkup,
  onDeleteMarkup,
  onExportMarkupPng,
  onInsertMarkupToBvkt,
  onBatchExportMarkups,
}: SavedMarkupsDrawerProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    const valid = new Set(markups.map((m) => m.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [markups]);

  const exportTargets = useMemo(() => {
    if (selectedIds.length === 0) return markups;
    const sel = new Set(selectedIds);
    return markups.filter((m) => sel.has(m.id));
  }, [markups, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const surfaceCls = "bg-surface border-line text-ink";
  const mutedCls = "text-ink-muted";

  const commitRename = () => {
    if (renamingId && renameDraft.trim()) {
      onRenameMarkup(renamingId, renameDraft.trim());
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  return (
    <div
      className={`pointer-events-auto mb-2 w-full rounded-2xl border shadow-float overflow-hidden ${surfaceCls}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-line">
        <div className="flex items-center gap-2">
          <PenTool className="w-4 h-4 text-danger" />
          <span className="text-xs font-bold">
            Danh sách ghi chú đã lưu ({markups.length})
          </span>
          {markups.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === markups.length ? [] : markups.map((m) => m.id)
                )
              }
              className="text-xs font-semibold text-accent hover:underline"
            >
              {selectedIds.length === markups.length ? "Bỏ chọn hết" : "Chọn tất cả"}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCreateNewMarkup}
            className="btn btn-sm btn-main"
          >
            <Plus />
            Ghi chú góc hiện tại
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`p-1 rounded-lg ${mutedCls} hover:text-danger`}
            title="Đóng bảng ghi chú"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {markups.length === 0 ? (
        <div className="px-4 py-6 text-center">
          <p className={`text-xs ${mutedCls}`}>
            Chưa có góc ghi chú nào cho mô hình này. Xoay mô hình tới góc cần góp ý rồi bấm{" "}
            <strong className="text-ink">Ghi chú góc hiện tại</strong> để phác thảo, khoanh mây sửa và ghi chú trực tiếp.
          </p>
        </div>
      ) : (
        <>
          <div className="max-h-56 overflow-y-auto divide-y divide-line">
            {markups.map((mk) => {
              const isActive = activeMarkupId === mk.id;
              const isRenaming = renamingId === mk.id;
              const isChecked = selectedIds.includes(mk.id);
              return (
                <div
                  key={mk.id}
                  className={`flex items-center justify-between gap-3 px-4 py-2 text-xs transition-tactile ${
                    isActive
                      ? "bg-danger-soft/75 text-ink"
                      : isChecked
                      ? "bg-accent-soft/70"
                      : "hover:bg-surface-subtle"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelect(mk.id)}
                      className="w-3.5 h-3.5 rounded accent-[var(--accent-primary)] cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => onRestoreMarkup(mk)}
                      className="w-16 h-10 rounded-lg overflow-hidden border border-line bg-surface-subtle shrink-0 flex items-center justify-center hover:ring-2 hover:ring-accent transition-all"
                      title="Khôi phục đúng góc camera của ghi chú này"
                    >
                      {mk.thumbnailDataUrl ? (
                        <img
                          src={mk.thumbnailDataUrl}
                          alt={mk.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <PenTool className="w-4 h-4 text-ink-muted" />
                      )}
                    </button>

                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRename();
                        }}
                        className="flex items-center gap-1 flex-1 min-w-0"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              e.stopPropagation();
                              setRenamingId(null);
                            }
                          }}
                          className={`flex-1 min-w-0 px-2 py-0.5 text-xs rounded border outline-none bg-surface-sunken border-line-strong text-ink placeholder:text-ink-muted focus:border-accent`}
                        />
                        <button
                          type="submit"
                          className="p-1 rounded bg-success text-on-success"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className={`p-1 rounded ${mutedCls}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRestoreMarkup(mk)}
                        onDoubleClick={() => {
                          setRenamingId(mk.id);
                          setRenameDraft(mk.name);
                        }}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="font-semibold truncate flex items-center gap-1.5">
                          <span className="truncate">{mk.name}</span>
                          <span className={`text-xs font-mono shrink-0 ${mutedCls}`}>
                            ({mk.items.length} nét)
                          </span>
                        </div>
                        <div className={`text-xs ${mutedCls}`}>
                          {new Date(mk.updatedAt).toLocaleString("vi-VN", {
                            hour: "2-digit",
                            minute: "2-digit",
                            day: "2-digit",
                            month: "2-digit",
                          })}
                        </div>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEditMarkup(mk)}
                      className="px-2 py-1 rounded-md text-xs font-semibold bg-accent-soft text-ink hover:bg-surface-hover transition-colors"
                      title="Mở chế độ vẽ sửa trực tiếp trên góc ghi chú này"
                    >
                      Sửa nét
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleVisibility(mk.id)}
                      className={`p-1.5 rounded-md transition-tactile ${mutedCls} hover:text-accent`}
                      title={mk.visible ? "Ẩn lớp nét vẽ" : "Hiện lớp nét vẽ"}
                    >
                      {mk.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportMarkupPng(mk)}
                      className={`p-1.5 rounded-md transition-tactile ${mutedCls} hover:text-success`}
                      title="Xuất ảnh PNG (3D + ghi chú)"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    {onInsertMarkupToBvkt && (
                      <button
                        type="button"
                        onClick={() => onInsertMarkupToBvkt(mk)}
                        className={`p-1.5 rounded-md transition-tactile ${mutedCls} hover:text-accent`}
                        title="Chèn ảnh ghi chú này vào Bản vẽ kỹ thuật (BVKT)"
                      >
                        <FileImage className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(mk.id);
                        setRenameDraft(mk.name);
                      }}
                      className={`p-1.5 rounded-md transition-colors ${mutedCls} hover:text-ink`}
                      title="Đổi tên góc ghi chú"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMarkup(mk.id)}
                      className={`p-1.5 rounded-md transition-colors ${mutedCls} hover:text-danger`}
                      title="Xóa ghi chú này"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Batch Export Footer */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t text-xs bg-surface-subtle border-line`}
          >
            <span className={`font-medium ${mutedCls}`}>
              {selectedIds.length > 0
                ? `Đang chọn ${selectedIds.length}/${markups.length} góc ghi chú`
                : `Xuất toàn bộ ${markups.length} góc ghi chú`}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={exportingMarkups}
                onClick={() => onBatchExportMarkups("pdf", exportTargets)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent hover:bg-accent-hover disabled:opacity-40 text-white transition-colors"
              >
                {exportingMarkups ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileDown className="w-3.5 h-3.5" />
                )}
                Xuất PDF ({exportTargets.length})
              </button>
              <button
                type="button"
                disabled={exportingMarkups}
                onClick={() => onBatchExportMarkups("png", exportTargets)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors bg-surface-sunken border-line-strong text-ink placeholder:text-ink-muted focus:border-accent`}
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Hình ảnh ({exportTargets.length})
              </button>
              {onInsertMarkupToBvkt && (
                <button
                  type="button"
                  disabled={exportingMarkups}
                  onClick={() => onBatchExportMarkups("bvkt", exportTargets)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-ink transition-tactile"
                >
                  <FileImage className="w-3.5 h-3.5" />
                  Chèn BVKT
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
