import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDialogFocus } from "../hooks/useDialogFocus";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileDown,
  ImagePlus,
  MessageSquarePlus,
  Move,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  BvktCalloutNote,
  BvktEditorSettings,
  BvktNoteColor,
  CapturedOrthoTarget,
  EditableBvktTargetItem,
  OrthoBatchResult,
  OrthoLayoutMode,
  OrthoViewId,
  composeEditableBvktPackage,
  exportOrthoBatchToPdf,
} from "../utils/orthoDrawingExporter";
import { DisplayUnit, RawSize3D, SourceScale, formatLength } from "../utils/threeUnits";

export interface BvktPreviewSession {
  overallRawSize: RawSize3D;
  capturedTargets: CapturedOrthoTarget[];
  initialItems: EditableBvktTargetItem[];
  initialSettings: BvktEditorSettings;
}

interface BvktPreviewEditorModalProps {
  session: BvktPreviewSession | null;
  sourceScale: SourceScale;
  darkStudio: boolean;
  onBackToSelect: () => void;
  onCloseAll: () => void;
  onAddTechDrawings?: (drawings: { dataUrl: string; title: string }[]) => void;
  onToast: (message: string) => void;
}

const VIEW_LABELS: { id: OrthoViewId; label: string }[] = [
  { id: "top", label: "Mặt bằng" },
  { id: "front", label: "Mặt đứng" },
  { id: "left", label: "Bên trái" },
  { id: "right", label: "Bên phải" },
];

const NOTE_COLORS: { id: BvktNoteColor; label: string; dotCls: string }[] = [
  { id: "red", label: "Đỏ", dotCls: "bg-red-600" },
  { id: "blue", label: "Xanh dương", dotCls: "bg-blue-600" },
  { id: "teal", label: "Xanh ngọc", dotCls: "bg-teal-600" },
  { id: "slate", label: "Đen", dotCls: "bg-slate-800" },
];

export const BvktPreviewEditorModal: React.FC<BvktPreviewEditorModalProps> = ({
  session,
  sourceScale,
  darkStudio,
  onBackToSelect,
  onCloseAll,
  onAddTechDrawings,
  onToast,
}) => {
  const [items, setItems] = useState<EditableBvktTargetItem[]>([]);
  const [settings, setSettings] = useState<BvktEditorSettings>({
    projectTitle: "Booth 3D",
    displayUnit: "mm",
    layoutMode: "combined2x2",
    includeCover: true,
    showGrid: true,
    showDimensions: true,
    dimFontScale: "md",
    coverFooterNote: "",
  });
  const [notes, setNotes] = useState<BvktCalloutNote[]>([]);
  const [activePageId, setActivePageId] = useState<string>("");
  const [inspectorTab, setInspectorTab] = useState<"sheet" | "global">("sheet");
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  // Màn hẹp không đủ chỗ cho 3 cột: mỗi lúc hiện một phần, mặc định là tờ bản vẽ
  const [compactPane, setCompactPane] = useState<"pages" | "sheet" | "edit">("sheet");
  const [placingNote, setPlacingNote] = useState<boolean>(false);
  const [noteColor, setNoteColor] = useState<BvktNoteColor>("red");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState<boolean>(false);

  const sheetStageRef = useRef<HTMLDivElement | null>(null);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const zoomPercentRef = useRef<number>(100);
  zoomPercentRef.current = zoomPercent;
  const pendingZoomAnchorRef = useRef<{
    relX: number;
    relY: number;
    cursorX: number;
    cursorY: number;
  } | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const BVKT_MIN_ZOOM = 50;
  const BVKT_MAX_ZOOM = 400;

  // Initialize editor state whenever a fresh preview session opens
  useEffect(() => {
    if (!session) return;
    setItems(session.initialItems);
    setSettings(session.initialSettings);
    setNotes([]);
    setZoomPercent(100);
    setPlacingNote(false);
    setSelectedNoteId(null);
    setInspectorTab("sheet");
    setActivePageId("");
  }, [session]);

  // Compose live pages & exportable batch directly from cached 3D captures (<10ms)
  const composed = useMemo(() => {
    if (!session) return { pages: [], batch: { sheets: [], summaryCoverDataUrl: null } as OrthoBatchResult };
    return composeEditableBvktPackage({
      capturedTargets: session.capturedTargets,
      overallRawSize: session.overallRawSize,
      sourceScale,
      items,
      settings,
      notes,
    });
  }, [session, sourceScale, items, settings, notes]);

  const { pages, batch } = composed;

  // Keep activePageId valid when pages change (e.g. toggling cover or switching 2x2 <-> separate4)
  useEffect(() => {
    if (pages.length === 0) return;
    if (!activePageId || !pages.some((p) => p.id === activePageId)) {
      const firstDrawing = pages.find((p) => p.kind !== "cover") || pages[0];
      setActivePageId(firstDrawing.id);
    }
  }, [pages, activePageId]);

  const activePageIndex = useMemo(() => {
    const idx = pages.findIndex((p) => p.id === activePageId);
    return idx >= 0 ? idx : 0;
  }, [pages, activePageId]);

  const activePage = pages[activePageIndex] || null;
  const activeItem = useMemo(
    () => (activePage?.targetId ? items.find((i) => i.id === activePage.targetId) || null : null),
    [activePage, items]
  );
  const activeCaptured = useMemo(
    () =>
      activePage?.targetId && session
        ? session.capturedTargets.find((c) => c.id === activePage.targetId) || null
        : null,
    [activePage, session]
  );

  const activeSheetScope: "combined" | OrthoViewId | null =
    activePage?.kind === "combined"
      ? "combined"
      : activePage?.kind === "single" && activePage.viewId
      ? activePage.viewId
      : null;

  const activeSheetNotes = useMemo(() => {
    if (!activePage?.targetId || !activeSheetScope) return [];
    return notes.filter(
      (n) => n.targetId === activePage.targetId && n.sheetScope === activeSheetScope
    );
  }, [notes, activePage, activeSheetScope]);

  // Rời màn hình này là mất tên, kích thước và ghi chú đã sửa trên bản vẽ, nên có sửa thì hỏi lại
  const [leaving, setLeaving] = useState<null | "back" | "close">(null);
  const edited =
    Boolean(session) &&
    (notes.length > 0 ||
      JSON.stringify(items) !== JSON.stringify(session?.initialItems) ||
      JSON.stringify(settings) !== JSON.stringify(session?.initialSettings));
  const go = (to: "back" | "close") => {
    setLeaving(null);
    if (to === "back") onBackToSelect();
    else onCloseAll();
  };
  const leave = (to: "back" | "close") => {
    if (leaving) setLeaving(null);
    else if (edited) setLeaving(to);
    else go(to);
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const rootRef = useRef<HTMLDivElement>(null);
  useDialogFocus(rootRef, Boolean(session));

  // Keyboard shortcuts: Left/Right page navigation & Esc
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (e.key === "Escape") {
        if (placingNote) setPlacingNote(false);
        // Đang gõ trong ô: Esc chỉ thoát khỏi ô, không rời màn hình
        else if (isEditing) (e.target as HTMLElement).blur();
        else leaveRef.current("back");
        return;
      }
      if (isEditing || pages.length <= 1) return;
      if (e.key === "ArrowLeft" && activePageIndex > 0) {
        setActivePageId(pages[activePageIndex - 1].id);
      } else if (e.key === "ArrowRight" && activePageIndex < pages.length - 1) {
        setActivePageId(pages[activePageIndex + 1].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [session, placingNote, pages, activePageIndex]);

  // Dragging callout pins smoothly over the sheet
  useEffect(() => {
    if (!draggingNoteId) return;
    const handlePointerMove = (e: PointerEvent) => {
      const rect = sheetStageRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      const nx = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0.04, Math.min(0.92, (e.clientY - rect.top) / rect.height));
      setNotes((prev) =>
        prev.map((n) => (n.id === draggingNoteId ? { ...n, x: nx, y: ny } : n))
      );
    };
    const handlePointerUp = () => {
      setDraggingNoteId(null);
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [draggingNoteId]);

  // Native non-passive mouse-wheel zoom on BVKT preview viewport (cursor-anchored)
  useEffect(() => {
    const vp = previewViewportRef.current;
    if (!vp || !session) return;

    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const prevZoom = zoomPercentRef.current;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      let nextZoom = Math.round(prevZoom * factor);
      if (nextZoom === prevZoom) {
        nextZoom = e.deltaY < 0 ? prevZoom + 5 : prevZoom - 5;
      }
      nextZoom = Math.max(BVKT_MIN_ZOOM, Math.min(BVKT_MAX_ZOOM, nextZoom));
      if (nextZoom === prevZoom) return;

      const vpRect = vp.getBoundingClientRect();
      const cursorX = e.clientX - vpRect.left;
      const cursorY = e.clientY - vpRect.top;
      const stage = sheetStageRef.current;
      if (stage) {
        const stageRect = stage.getBoundingClientRect();
        pendingZoomAnchorRef.current = {
          relX: Math.max(0, Math.min(1, (e.clientX - stageRect.left) / (stageRect.width || 1))),
          relY: Math.max(0, Math.min(1, (e.clientY - stageRect.top) / (stageRect.height || 1))),
          cursorX,
          cursorY,
        };
      }
      setZoomPercent(nextZoom);
    };

    vp.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => vp.removeEventListener("wheel", handleNativeWheel);
  }, [session, activePageId]);

  // Preserve cursor focal point after zoomPercent updates the sheet dimensions
  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const vp = previewViewportRef.current;
    const stage = sheetStageRef.current;
    if (!anchor || !vp || !stage) return;
    pendingZoomAnchorRef.current = null;

    const targetLeft = stage.offsetLeft + anchor.relX * stage.offsetWidth - anchor.cursorX;
    const targetTop = stage.offsetTop + anchor.relY * stage.offsetHeight - anchor.cursorY;
    vp.scrollLeft = Math.max(0, targetLeft);
    vp.scrollTop = Math.max(0, targetTop);
  }, [zoomPercent]);

  // Drag-to-pan inside BVKT preview viewport
  useEffect(() => {
    if (!isPanning) return;
    const handlePointerMove = (e: PointerEvent) => {
      const pan = panStateRef.current;
      const vp = previewViewportRef.current;
      if (!pan || !pan.active || !vp) return;
      vp.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
      vp.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
    };
    const handlePointerUp = () => {
      if (panStateRef.current) panStateRef.current.active = false;
      setIsPanning(false);
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isPanning]);

  if (!session) return null;

  const updateItem = (id: string, patch: Partial<EditableBvktTargetItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(nextIdx, 0, moved);
      // Auto re-sequence KT-01, KT-02... if codes follow default KT-XX pattern
      let seq = 1;
      return next.map((it) => {
        if (!it.enabled) return it;
        const isAutoCode = /^KT-\d{2}$/i.test(it.sheetCode.trim());
        const nextCode = isAutoCode ? `KT-${String(seq).padStart(2, "0")}` : it.sheetCode;
        seq += 1;
        return { ...it, sheetCode: nextCode };
      });
    });
  };

  const handleRenumberAllCodes = () => {
    let seq = 1;
    setItems((prev) =>
      prev.map((it) => {
        if (!it.enabled) return it;
        const code = `KT-${String(seq).padStart(2, "0")}`;
        seq += 1;
        return { ...it, sheetCode: code };
      })
    );
    onToast("Đã đánh lại mã bản vẽ từ KT-01");
  };

  const handleSheetClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!placingNote || !activePage?.targetId || !activeSheetScope) return;
    const rect = sheetStageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const nx = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.9, (e.clientY - rect.top) / rect.height));
    const newNote: BvktCalloutNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      targetId: activePage.targetId,
      sheetScope: activeSheetScope,
      x: nx,
      y: ny,
      text: `Ghi chú kỹ thuật #${activeSheetNotes.length + 1}`,
      color: noteColor,
    };
    setNotes((prev) => [...prev, newNote]);
    setSelectedNoteId(newNote.id);
    setPlacingNote(false);
    setInspectorTab("sheet");
  };

  const handleExportPdf = () => {
    if (batch.sheets.length === 0) {
      onToast("Cần bật ít nhất 1 bản vẽ để xuất PDF");
      return;
    }
    const totalPages = exportOrthoBatchToPdf(batch, settings.projectTitle || "Booth_3D");
    onToast(`Đã xuất file PDF BVKT (${totalPages} trang A4 ngang)`);
    onCloseAll();
  };

  const handleDownloadCurrentPng = () => {
    if (!activePage) return;
    const safeName = `${activePage.sheetCode}_${activePage.title}`
      .replace(/[^\p{L}\p{N}_-]+/gu, "_")
      .replace(/^_+|_+$/g, "");
    const a = document.createElement("a");
    a.href = activePage.dataUrl;
    a.download = `${safeName || "BVKT_Sheet"}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast(`Đã tải ảnh PNG: ${activePage.sheetCode} — ${activePage.title}`);
  };

  const handleInsertIntoApp = () => {
    if (!onAddTechDrawings || batch.sheets.length === 0) return;
    onAddTechDrawings(batch.sheets.map(({ dataUrl, title }) => ({ dataUrl, title })));
    onToast(`Đã chèn ${batch.sheets.length} trang BVKT vào Hồ sơ dự án`);
    onCloseAll();
  };

  const shellBg = "bg-canvas text-ink";
  const panelBg = "bg-surface border-line text-ink";
  const mutedCls = "text-ink-muted";
  const dividerCls = "border-line";

  const enabledItemCount = items.filter((i) => i.enabled).length;

  return (
    <div
      className={`fixed inset-0 z-[95] flex flex-col overflow-hidden select-none ${darkStudio ? "studio-dark" : ""} ${shellBg}`}
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Xem trước và chỉnh sửa BVKT"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Action & Toolbar */}
      <header
        className={`flex flex-wrap items-center justify-between gap-3 max-lg:gap-2 px-4 max-sm:px-3 py-2 border-b shrink-0 ${panelBg}`}
      >
        {/* Left: Back + Title */}
        <div className="flex items-center gap-2.5 min-w-0 max-lg:w-full">
          <button
            type="button"
            onClick={() => leave("back")}
            className="btn btn-bare max-sm:w-[42px] max-sm:!px-0 shrink-0"
            title="Quay lại chọn lại phần cần xuất"
          >
            <ArrowLeft />
            <span className="max-sm:sr-only">Chọn lại khối</span>
          </button>

          <div className="w-px h-5 bg-line" />

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold truncate text-ink">
                Xem trước<span className="max-sm:hidden"> và chỉnh sửa</span> BVKT
              </h2>
              <span className="text-xs tabular-nums whitespace-nowrap text-ink-muted">
                · {pages.length} trang
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => leave("close")}
            className="lg:!hidden ml-auto shrink-0 btn btn-bare btn-icon"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Zoom & Direct On-Sheet Annotation Tool */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex items-center p-[3px] rounded-[8px] bg-track"
            title="Lăn chuột trên bản vẽ để phóng to / thu nhỏ (50% – 400%)"
          >
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.max(BVKT_MIN_ZOOM, z - 20))}
              className="w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-accent transition-tactile"
              title="Thu nhỏ"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomPercent(100)}
              className="px-2 py-1 text-xs tabular-nums font-semibold text-ink whitespace-nowrap"
              title="Đưa về 100% vừa khung"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.min(BVKT_MAX_ZOOM, z + 20))}
              className="w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-accent transition-tactile"
              title="Phóng to"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {activePage && activePage.kind !== "cover" && (
            <button
              type="button"
              onClick={() => {
                setCompactPane("sheet");
                setPlacingNote((v) => !v);
              }}
              className={`btn shrink-0 ${
                placingNote
                  ? "bg-accent-soft border-accent text-ink"
                  : "btn-bare"
              }`}
              title="Click lên bất kỳ vị trí nào trên bản vẽ để gắn ghi chú kỹ thuật"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>
                {placingNote ? "Đang chọn vị trí..." : "Ghi chú"}
                {!placingNote && <span className="max-sm:hidden"> lên bản vẽ</span>}
              </span>
            </button>
          )}
        </div>

        {/* Right: Direct Export Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!activePage}
            onClick={handleDownloadCurrentPng}
            className="btn btn-line"
            title="Tải ảnh PNG độ phân giải cao của trang đang xem"
          >
            <Download />
            <span>PNG<span className="max-sm:hidden"> trang này</span></span>
          </button>

          {onAddTechDrawings && (
            <button
              type="button"
              disabled={batch.sheets.length === 0}
              onClick={handleInsertIntoApp}
              className="btn btn-line"
            >
              <ImagePlus />
              <span className="hidden md:inline">Chèn vào dự án ({batch.sheets.length})</span>
            </button>
          )}

          <button
            type="button"
            disabled={batch.sheets.length === 0}
            onClick={handleExportPdf}
            className="btn btn-main"
          >
            <FileDown />
            <span>Xuất PDF<span className="max-sm:hidden"> ({pages.length} trang)</span></span>
          </button>

          <button
            type="button"
            onClick={() => leave("close")}
            aria-label="Đóng"
            className="max-lg:!hidden btn btn-bare btn-icon"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {leaving && (
        <div role="alertdialog" aria-label="Bản vẽ chưa xuất" className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-warning-border bg-warning-soft text-xs text-ink">
          <span className="font-medium">Bản vẽ đã sửa nhưng chưa xuất. Rời màn hình này sẽ mất phần đã sửa.</span>
          <span className="flex items-center gap-2">
            <button type="button" onClick={() => go(leaving)} className="btn btn-stop">
              Bỏ chỉnh sửa
            </button>
            <button type="button" autoFocus onClick={() => setLeaving(null)} className="btn btn-line">
              Sửa tiếp
            </button>
          </span>
        </div>
      )}

      <div role="tablist" aria-label="Phần đang xem" className={`lg:hidden shrink-0 grid grid-cols-3 border-b ${panelBg}`}>
        {([["pages", "Danh sách trang"], ["sheet", "Bản vẽ"], ["edit", "Chỉnh sửa"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={compactPane === id}
            onClick={() => setCompactPane(id)}
            className={`h-11 border-b-2 text-[13px] font-semibold transition-colors ${
              compactPane === id ? "border-accent text-ink" : "border-transparent text-ink-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main 3-Pane Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT RAIL: Page Thumbnails & Item Order */}
        <aside
          className={`w-full lg:w-64 lg:border-r flex flex-col min-h-0 shrink-0 ${compactPane === "pages" ? "" : "max-lg:hidden"} ${panelBg}`}
        >
          <div className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${dividerCls}`}>
            <span className="text-xs font-semibold">
              Danh sách trang ({pages.length})
            </span>
            <button
              type="button"
              onClick={handleRenumberAllCodes}
              className="text-xs font-semibold text-accent hover:underline whitespace-nowrap"
              title="Đánh lại số thứ tự KT-01, KT-02..."
            >
              Đánh lại mã
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {/* Cover Page Quick Toggle */}
            <label
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition-tactile ${
                settings.includeCover
                  ? "border-accent-border bg-accent-soft text-ink"
                  : "border-line bg-surface-subtle text-ink-secondary"
              }`}
            >
              <span className="font-medium truncate">Trang 1: Mục lục BVKT</span>
              <input
                type="checkbox"
                checked={settings.includeCover}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, includeCover: e.target.checked }))
                }
                className="w-3.5 h-3.5 accent-[var(--accent-primary)] rounded cursor-pointer"
              />
            </label>

            {/* Rendered Page Cards */}
            <div className="space-y-2 pt-1">
              {pages.map((page, idx) => {
                const isSelected = page.id === activePage?.id;
                return (
                  <button
                    key={page.id}
                    type="button"
                    onClick={() => {
                      setActivePageId(page.id);
                      setCompactPane("sheet");
                      setPlacingNote(false);
                      if (page.kind === "cover") {
                        setInspectorTab("global");
                      } else {
                        setInspectorTab("sheet");
                      }
                    }}
                    className={`w-full text-left rounded-[10px] border p-2 transition-tactile ${
                      isSelected
                        ? "border-accent ring-2 ring-accent/25 bg-accent-soft"
                        : "border-line hover:border-line-strong bg-surface"
                    }`}
                  >
                    <div className="aspect-[1920/1356] w-full rounded-md overflow-hidden border border-line bg-white mb-1.5">
                      <img
                        src={page.dataUrl}
                        alt={page.title}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-accent shrink-0">
                        {page.sheetCode}
                      </span>
                      <span className={`text-xs tabular-nums ${isSelected ? "text-ink-secondary" : mutedCls}`}>
                        Tr.{idx + 1}
                      </span>
                    </div>
                    <div className="text-xs font-semibold truncate mt-0.5 text-ink">{page.title}</div>
                    <div className={`text-xs truncate ${isSelected ? "text-ink-secondary" : mutedCls}`}>{page.subtitle}</div>
                  </button>
                );
              })}
            </div>

            {/* Target Item Order & Visibility Controls */}
            {items.length > 1 && (
              <div className={`pt-3 mt-3 border-t space-y-1.5 ${dividerCls}`}>
                <div className={`text-xs font-semibold px-1 ${mutedCls}`}>
                  Thứ tự hạng mục ({enabledItemCount}/{items.length})
                </div>
                {items.map((it, idx) => (
                  <div
                    key={it.id}
                    className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-xs ${
                      it.enabled
                        ? "border-line bg-surface-subtle"
                        : "border-dashed border-line-strong opacity-55"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => updateItem(it.id, { enabled: !it.enabled })}
                      className={`w-6 h-6 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded transition-tactile shrink-0 ${
                        it.enabled ? "text-accent" : mutedCls
                      }`}
                      title={it.enabled ? "Ẩn hạng mục khỏi file xuất" : "Hiện lại hạng mục"}
                    >
                      {it.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <span className="truncate flex-1 font-medium" title={it.itemName}>
                      {it.itemName}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        className={`w-6 h-6 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded disabled:opacity-30 ${mutedCls} hover:text-accent transition-tactile`}
                        title="Đưa lên trước"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        className={`w-6 h-6 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded disabled:opacity-30 ${mutedCls} hover:text-accent transition-tactile`}
                        title="Đưa xuống sau"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* CENTER STAGE: Live Interactive A4 Blueprint Canvas */}
        <main className={`flex-1 min-w-0 flex flex-col overflow-hidden relative ${compactPane === "sheet" ? "" : "max-lg:hidden"}`}>
          {placingNote && (
            <div className="px-4 py-2 bg-danger text-on-danger text-xs font-semibold flex items-center justify-between gap-2 shrink-0">
              <span>
                Click vào bất kỳ vị trí nào trên bản vẽ để đặt ghi chú kỹ thuật · Nhấn Esc để hủy
              </span>
              <button
                type="button"
                onClick={() => setPlacingNote(false)}
                className="px-2.5 h-7 max-lg:h-9 rounded border border-current/40 hover:bg-current/10 text-xs"
              >
                Hủy
              </button>
            </div>
          )}

          <div
            ref={previewViewportRef}
            onPointerDown={(e) => {
              const vp = previewViewportRef.current;
              if (!vp) return;
              // Pan with middle mouse button anytime, or left mouse drag when not placing a note
              const isMiddle = e.button === 1;
              const isLeftPan = e.button === 0 && !placingNote && !draggingNoteId;
              if (!isMiddle && !isLeftPan) return;
              if (isMiddle) e.preventDefault();
              panStateRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                scrollLeft: vp.scrollLeft,
                scrollTop: vp.scrollTop,
              };
              setIsPanning(true);
            }}
            className={`flex-1 overflow-auto p-5 sm:p-8 flex relative select-none ${
              isPanning
                ? "cursor-grabbing"
                : placingNote
                  ? "cursor-crosshair"
                  : zoomPercent > 100
                    ? "cursor-grab"
                    : "cursor-default"
            }`}
          >
            {activePage ? (
              <div
                ref={sheetStageRef}
                onClick={handleSheetClick}
                className={`relative m-auto shrink-0 bg-white shadow-float border border-line ${
                  placingNote ? "cursor-crosshair" : isPanning ? "cursor-grabbing" : zoomPercent > 100 ? "cursor-grab" : "cursor-default"
                }`}
                style={{
                  width: `${Math.round(9.4 * zoomPercent)}px`,
                  maxWidth: zoomPercent <= 100 ? "100%" : "none",
                  aspectRatio: "1920 / 1356",
                }}
              >
                <img
                  src={activePage.dataUrl}
                  alt={activePage.title}
                  draggable={false}
                  className="w-full h-full object-contain block pointer-events-none"
                />

                {/* Draggable Interactive Handles over baked callout anchor pins */}
                {activePage.kind !== "cover" &&
                  activeSheetNotes.map((note, idx) => {
                    const isActiveNote = selectedNoteId === note.id;
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedNoteId(note.id);
                          setDraggingNoteId(note.id);
                          setInspectorTab("sheet");
                        }}
                        onClick={(e) => e.stopPropagation()}
                        title={`Kéo để di chuyển ghi chú #${idx + 1}: ${note.text}`}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing transition-tactile ${
                          isActiveNote
                            ? "ring-2 ring-accent bg-accent/20"
                            : "hover:ring-2 hover:ring-ink-muted/70 bg-transparent"
                        }`}
                        style={{
                          left: `${note.x * 100}%`,
                          top: `${note.y * 100}%`,
                        }}
                      >
                        <Move className="w-3 h-3 text-transparent hover:text-accent" />
                      </button>
                    );
                  })}
              </div>
            ) : (
              <div className={`text-sm ${mutedCls}`}>
                Hãy bật ít nhất 1 hạng mục ở cột bên trái để xem trước bản vẽ.
              </div>
            )}
          </div>

          {/* Bottom Page Navigation Bar */}
          {pages.length > 0 && (
            <div
              className={`px-4 py-2 border-t flex items-center justify-between gap-3 text-xs shrink-0 ${panelBg}`}
            >
              <button
                type="button"
                disabled={activePageIndex <= 0}
                onClick={() => setActivePageId(pages[activePageIndex - 1].id)}
                className={`flex items-center justify-center btn btn-sm btn-bare`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="max-sm:sr-only">Trang trước</span>
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-accent shrink-0">
                  {activePage?.sheetCode}
                </span>
                <span className="truncate font-semibold">{activePage?.title}</span>
                <span className={`tabular-nums shrink-0 ${mutedCls}`}>
                  ({activePageIndex + 1} / {pages.length})
                </span>
              </div>

              <button
                type="button"
                disabled={activePageIndex >= pages.length - 1}
                onClick={() => setActivePageId(pages[activePageIndex + 1].id)}
                className={`flex items-center justify-center btn btn-sm btn-bare`}
              >
                <span className="max-sm:sr-only">Trang sau</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </main>

        {/* RIGHT INSPECTOR: Live Direct Editing Controls */}
        <aside
          className={`w-full lg:w-[330px] xl:w-[360px] lg:border-l flex flex-col min-h-0 shrink-0 ${compactPane === "edit" ? "" : "max-lg:hidden"} ${panelBg}`}
        >
          {/* Inspector Mode Tabs */}
          <div className={`p-2.5 border-b ${dividerCls}`}>
            <div className="seg [&>button]:flex-1">
              <button
                type="button"
                onClick={() => setInspectorTab("sheet")}
                className={`${inspectorTab === "sheet" ? "picked" : ""}`}
              >
                Chỉnh bản vẽ này
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("global")}
                className={`flex items-center justify-center gap-1.5 ${inspectorTab === "global" ? "picked" : ""}`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Cài đặt chung
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
            {inspectorTab === "sheet" && activeItem && activeCaptured ? (
              <>
                {/* Item Name & Sheet Code */}
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-1 space-y-1">
                      <label className="font-semibold block">Mã BV</label>
                      <input
                        type="text"
                        value={activeItem.sheetCode}
                        onChange={(e) =>
                          updateItem(activeItem.id, { sheetCode: e.target.value })
                        }
                        className={`field !min-h-[34px] max-lg:!min-h-[42px] !px-2.5 !text-[13px]`}
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <label className="font-semibold block">Tên hạng mục / Khối</label>
                      <input
                        type="text"
                        value={activeItem.itemName}
                        onChange={(e) =>
                          updateItem(activeItem.id, { itemName: e.target.value })
                        }
                        className={`field !min-h-[34px] max-lg:!min-h-[42px] !px-2.5 !text-[13px]`}
                      />
                    </div>
                  </div>

                  {/* Production Spec Strip */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-semibold">Quy cách sản xuất trên bản vẽ</label>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={activeItem.showSpecStrip}
                          onChange={(e) =>
                            updateItem(activeItem.id, { showSpecStrip: e.target.checked })
                          }
                          className="w-3.5 h-3.5 accent-[var(--accent-primary)] rounded cursor-pointer"
                        />
                        <span className={mutedCls}>Hiển thị</span>
                      </label>
                    </div>
                    <textarea
                      rows={2}
                      value={activeItem.productionSpec}
                      onChange={(e) =>
                        updateItem(activeItem.id, {
                          productionSpec: e.target.value,
                          showSpecStrip: true,
                        })
                      }
                      placeholder="VD: Ván MDF CNC đóng khối · Hoàn thiện dán decal (SL: 1 cái)"
                      className={`field !py-2 !px-2.5 !text-[13px] resize-none leading-relaxed`}
                    />
                  </div>
                </div>

                {/* Rounded / Workshop Dimensions Override */}
                <div className={`pt-4 border-t space-y-2.5 ${dividerCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      Làm tròn / Hiệu chỉnh kích thước ({settings.displayUnit})
                    </span>
                    {(activeItem.overrideW || activeItem.overrideH || activeItem.overrideD) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateItem(activeItem.id, {
                            overrideW: "",
                            overrideH: "",
                            overrideD: "",
                          })
                        }
                        className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Số đo 3D gốc
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label className={`text-xs block ${mutedCls}`}>Rộng (W)</label>
                      <input
                        type="text"
                        value={activeItem.overrideW}
                        onChange={(e) =>
                          updateItem(activeItem.id, { overrideW: e.target.value })
                        }
                        placeholder={formatLength(
                          activeCaptured.rawSize.x,
                          sourceScale,
                          settings.displayUnit
                        )}
                        className={`field !min-h-[34px] max-lg:!min-h-[42px] !px-2.5 !text-[13px]`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={`text-xs block ${mutedCls}`}>Cao (H)</label>
                      <input
                        type="text"
                        value={activeItem.overrideH}
                        onChange={(e) =>
                          updateItem(activeItem.id, { overrideH: e.target.value })
                        }
                        placeholder={formatLength(
                          activeCaptured.rawSize.y,
                          sourceScale,
                          settings.displayUnit
                        )}
                        className={`field !min-h-[34px] max-lg:!min-h-[42px] !px-2.5 !text-[13px]`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={`text-xs block ${mutedCls}`}>Sâu (D)</label>
                      <input
                        type="text"
                        value={activeItem.overrideD}
                        onChange={(e) =>
                          updateItem(activeItem.id, { overrideD: e.target.value })
                        }
                        placeholder={formatLength(
                          activeCaptured.rawSize.z,
                          sourceScale,
                          settings.displayUnit
                        )}
                        className={`field !min-h-[34px] max-lg:!min-h-[42px] !px-2.5 !text-[13px]`}
                      />
                    </div>
                  </div>
                  <p className={`text-xs ${mutedCls}`}>
                    Để trống sẽ tự dùng kích thước chuẩn từ mô hình 3D. Nhập số mới để làm tròn cho thợ xưởng dễ cắt.
                  </p>
                </div>

                {/* Choose Visible Projections */}
                <div className={`pt-4 border-t space-y-2.5 ${dividerCls}`}>
                  <div className="font-semibold">Mặt chiếu hiển thị cho hạng mục này</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {VIEW_LABELS.map((v) => {
                      const active = activeItem.visibleViews[v.id] !== false;
                      const activeCount = VIEW_LABELS.filter(
                        (vl) => activeItem.visibleViews[vl.id] !== false
                      ).length;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            if (active && activeCount <= 1) {
                              onToast("Cần giữ lại ít nhất 1 mặt chiếu");
                              return;
                            }
                            updateItem(activeItem.id, {
                              visibleViews: {
                                ...activeItem.visibleViews,
                                [v.id]: !active,
                              },
                            });
                          }}
                          className={`px-2.5 py-2 rounded-lg border text-xs font-medium text-left transition-tactile flex items-center justify-between ${
                            active
                              ? "border-accent-border bg-accent-soft text-ink font-semibold"
                              : "border-line text-ink-muted hover:border-line-strong hover:text-ink"
                          }`}
                        >
                          <span>{v.label}</span>
                          {active ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Direct On-Sheet Callout Notes */}
                <div className={`pt-4 border-t space-y-2.5 ${dividerCls}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      Ghi chú trên bản vẽ ({activeSheetNotes.length})
                    </span>
                    <div className="flex items-center gap-1">
                      {NOTE_COLORS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setNoteColor(c.id)}
                          aria-label={`Chọn màu ghi chú: ${c.label}`}
                          aria-pressed={noteColor === c.id}
                          title={`Màu mặc định: ${c.label}`}
                          className={`w-6 h-6 rounded-full flex items-center justify-center transition-tactile ${
                            noteColor === c.id ? "ring-2 ring-accent bg-surface" : "hover:bg-surface-hover"
                          }`}
                        >
                          <span className={`w-3.5 h-3.5 rounded-full ${c.dotCls} ${noteColor === c.id ? "opacity-100" : "opacity-75"}`} />
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                          setCompactPane("sheet");
                          setPlacingNote((v) => !v);
                        }}
                    className={`w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border text-xs font-semibold transition-tactile ${
                      placingNote
                        ? "bg-danger border-danger text-on-danger"
                        : "border-line-strong bg-surface-subtle hover:bg-surface-hover text-ink"
                    }`}
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    {placingNote ? "Click lên bản vẽ để đặt ghi chú..." : "+ Đặt ghi chú mới lên bản vẽ"}
                  </button>

                  {activeSheetNotes.length > 0 && (
                    <div className="space-y-2">
                      {activeSheetNotes.map((note, idx) => (
                        <div
                          key={note.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedNoteId(note.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedNoteId(note.id);
                            }
                          }}
                          className={`p-2.5 rounded-[10px] border space-y-2 transition-tactile cursor-pointer ${
                            selectedNoteId === note.id
                              ? "border-accent-border bg-accent-soft/60"
                              : "border-line bg-surface-subtle"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">
                              Ghi chú #{idx + 1}
                            </span>
                            <div className="flex items-center gap-0.5">
                              {NOTE_COLORS.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  aria-label={`Đổi màu ghi chú #${idx + 1}: ${c.label}`}
                                  aria-pressed={note.color === c.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setNotes((prev) =>
                                      prev.map((n) =>
                                        n.id === note.id ? { ...n, color: c.id } : n
                                      )
                                    );
                                  }}
                                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-tactile ${
                                    note.color === c.id ? "ring-2 ring-accent bg-surface" : "hover:bg-surface-hover"
                                  }`}
                                  title={c.label}
                                >
                                  <span className={`w-3 h-3 rounded-full ${c.dotCls} ${note.color === c.id ? "opacity-100" : "opacity-60"}`} />
                                </button>
                              ))}
                              <button
                                type="button"
                                aria-label={`Xóa ghi chú #${idx + 1}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setNotes((prev) => prev.filter((n) => n.id !== note.id));
                                }}
                                className="w-6 h-6 flex items-center justify-center rounded text-ink-muted hover:text-danger transition-tactile"
                                title="Xóa ghi chú"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={note.text}
                            onChange={(e) =>
                              setNotes((prev) =>
                                prev.map((n) =>
                                  n.id === note.id ? { ...n, text: e.target.value } : n
                                )
                              )
                            }
                            placeholder="Nhập nội dung ghi chú xưởng..."
                            className={`field !min-h-[34px] max-lg:!min-h-[42px] !px-2.5 !text-[13px]`}
                          />
                          <div className={`text-xs ${mutedCls}`}>
                            Mẹo: Kéo chấm tròn trên bản vẽ để di chuyển vị trí ghi chú.
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* GLOBAL SETTINGS TAB (or Cover Page) */
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="font-semibold block">Tên dự án / Khung tên chung</label>
                  <input
                    type="text"
                    value={settings.projectTitle}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, projectTitle: e.target.value }))
                    }
                    placeholder="VD: Booth Triển Lãm ABC 2026"
                    className={`field !py-2 !px-2.5 !text-[13px] resize-none leading-relaxed`}
                  />
                </div>

                {/* Layout Mode Switch */}
                <div className="space-y-1.5">
                  <label className="font-semibold block">Bố cục dàn trang A4</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "combined2x2", label: "Gộp 2×2 (Gọn)" },
                        { id: "separate4", label: "4 trang rời (Lớn)" },
                      ] as { id: OrthoLayoutMode; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setSettings((s) => ({ ...s, layoutMode: opt.id }))
                        }
                        className={`py-2 px-2.5 rounded-lg border text-xs font-semibold transition-tactile ${
                          settings.layoutMode === opt.id
                            ? "border-accent bg-accent text-accent-ink"
                            : "border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Display Unit */}
                <div className="space-y-1.5">
                  <label className="font-semibold block">Đơn vị đo trên bản vẽ</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["mm", "cm", "m"] as DisplayUnit[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setSettings((s) => ({ ...s, displayUnit: u }))}
                        className={`py-1.5 rounded-lg border tabular-nums text-xs font-semibold transition-tactile ${
                          settings.displayUnit === u
                            ? "border-accent bg-accent text-accent-ink"
                            : "border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle"
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dimension Font Size */}
                <div className="space-y-1.5">
                  <label className="font-semibold block">Cỡ chữ đường kích thước</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "sm", label: "Nhỏ" },
                        { id: "md", label: "Vừa" },
                        { id: "lg", label: "Lớn" },
                      ] as { id: "sm" | "md" | "lg"; label: string }[]
                    ).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() =>
                          setSettings((s) => ({ ...s, dimFontScale: sz.id }))
                        }
                        className={`py-1.5 rounded-lg border text-xs font-semibold transition-tactile ${
                          settings.dimFontScale === sz.id
                            ? "border-accent bg-accent text-accent-ink"
                            : "border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle"
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Display Toggles */}
                <div className={`pt-3 border-t space-y-2.5 ${dividerCls}`}>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-medium">Hiện lưới kỹ thuật nền bản vẽ</span>
                    <input
                      type="checkbox"
                      checked={settings.showGrid}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, showGrid: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[var(--accent-primary)] rounded cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-medium">Hiện đường kích thước W / H / D</span>
                    <input
                      type="checkbox"
                      checked={settings.showDimensions}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, showDimensions: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[var(--accent-primary)] rounded cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-medium">Kèm Trang 1: Mục lục BVKT</span>
                    <input
                      type="checkbox"
                      checked={settings.includeCover}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, includeCover: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[var(--accent-primary)] rounded cursor-pointer"
                    />
                  </label>
                </div>

                {/* Cover Footer Note */}
                {settings.includeCover && (
                  <div className={`pt-3 border-t space-y-1.5 ${dividerCls}`}>
                    <label className="font-semibold block">
                      Ghi chú chân trang mục lục (tùy chọn)
                    </label>
                    <textarea
                      rows={2}
                      value={settings.coverFooterNote}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, coverFooterNote: e.target.value }))
                      }
                      placeholder="VD: Kiểm tra kích thước thực tế tại mặt bằng trước khi cắt CNC..."
                      className={`field !py-2 !px-2.5 !text-[13px] resize-none leading-relaxed`}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
