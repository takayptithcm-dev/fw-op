import React, { Suspense, useEffect, useRef, useState, useCallback, useId, useMemo } from "react";
import { FwLogoLoader } from "./shell/FwLogoLoader";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { attachInstancedProxy } from "../utils/instancedProxy";
import { cameraPose, type FitPreset } from "../utils/cameraFit";
import { viewer3dKey } from "../utils/viewer3dKeys";
import { DISPLAY_MODES, EdgeLines, FOV_PARALLEL, FOV_PERSPECTIVE, MaterialLook, clipRange, distanceRatio, type DisplayMode } from "../utils/viewerDisplay";
import { layersOf, takeHidden } from "../utils/modelStructure";
import { ViewportMenu, type ViewportMenuItem } from "./shell/ViewportMenu";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { Loading3DCard } from "./shell/Loading3DCard";
import {
  X,
  Upload,
  Box,
  DraftingCompass,
  Ruler,
  MousePointerClick,
  Move3D,
  Camera,
  Copy,
  Check,
  Trash2,
  Eye,
  EyeOff,
  ScanEye,
  Undo2,
  Sun,
  Moon,
  ChevronDown,
  ChevronUp,
  Layers,
  Grid3X3,
  Magnet,
  RotateCcw,
  Download,
  ImagePlus,
  AlertCircle,
  Loader2,
  Crosshair,
  LayoutGrid,
  FileDown,
  Search,
  BoxSelect,
  FolderPlus,
  Pencil,
  Tag,
  ClipboardList,
  Send,
  PenTool,
  Sparkles,
  Ungroup,
  ChevronRight,
  Group,
  LogIn,
  LogOut,
  HelpCircle,
  ArrowLeft,
  PanelRightClose,
  PanelRightOpen,
  SlidersHorizontal,
} from "lucide-react";
import { PanelScroll } from "./PanelScroll";
import {
  AxisLock,
  CameraPreset,
  DisplayUnit,
  Loaded3DSession,
  MeasurementItem,
  ModelGroupInfo,
  PRODUCTION_SPEC_CATEGORIES,
  PRODUCTION_SPEC_PRESETS,
  PartInfo,
  ProductionSpecCategoryId,
  ProductionSpecPreset,
  ProductionSpecTag,
  RawSize3D,
  SourceScale,
  ToolMode,
  convertSceneValue,
  copyToClipboard,
  formatLength,
  formatNumber,
  formatSpecSummary,
  specKeyOf,
  formatWxHxD,
  getScaleToMm,
} from "../utils/threeUnits";
import { createContactShadowTexture, createDemoBoothModel } from "../utils/demoBoothModel";
import {
  SUPPORTED_3D_ACCEPT,
  SUPPORTED_3D_FULL_LABEL,
  SUPPORTED_3D_SHORT_LABEL,
  load3DModelFromFiles,
} from "../utils/load3DModel";
import {
  EditableBvktTargetItem,
  OrthoExportTargetItem,
  OrthoLayoutMode,
  captureOrthoTargetsForPreview,
  exportOrthoBatchToPdf,
  generateOrthoBatchSheets,
} from "../utils/orthoDrawingExporter";
import type { BvktPreviewSession } from "./BvktPreviewEditorModal";
const CadDrawingStudio = React.lazy(() =>
  import("./cad/CadDrawingStudio").then((m) => ({ default: m.CadDrawingStudio }))
);
const BvktPreviewEditorModal = React.lazy(() =>
  import("./BvktPreviewEditorModal").then((m) => ({
    default: m.BvktPreviewEditorModal,
  }))
);
import { worldTriangles, type TriangleSource } from "../utils/cncGeometry";
import type { DrawingPart, DrawingRequest } from "../utils/cad/layout";
import { confirmDropSpecs, exportGroupPick,
  innerSpecText, hiddenBySpecView, resolveManualHidden, taggedMeshUuids, type SpecView } from "../utils/specVisibility";
import { addCustomSpec, loadCustomSpecs, removeCustomSpec } from "../utils/customSpecs";
import { registerMcpScene, touchMcpScene, useMcpLink, type McpScene } from "../utils/mcpLink";
import { MarqueeSelectMode, selectMeshesInMarquee } from "../utils/marqueeSelect3D";
import {
  computeGroupInfoFromMeshes,
  extractModelGroups,
} from "../utils/modelGroups";
import {
  buildGroupTree,
  coverNodes,
  groupNodes,
  indexTree,
  meshesOf,
  moveInto,
  moveOut,
  nextGroupName,
  nodeInfoReader,
  ownerAt,
  pathOf,
  renameNodes,
  ungroupNodes,
  type GroupNode,
  type TreeIndex,
} from "../utils/groupTree";
import {
  MarkupExportPageInput,
  MarkupItem,
  SavedViewportMarkup,
  compositeViewportWithMarkup,
  exportMarkupsToPdf,
  generateMarkupThumbnail,
  loadSavedMarkups,
  persistSavedMarkups,
  triggerSequentialPngDownloads,
} from "../utils/markup3D";
import {
  SavedMarkupsDrawer,
  ViewportMarkupOverlay,
} from "./ViewportMarkupOverlay";
import { Viewer3DAiChat } from "./Viewer3DAiChat";
import { COMPACT_SCREEN, useMediaQuery } from "../hooks/useMediaQuery";
import AppMenuBar, { type DocTab, type MenuDef } from "./shell/AppMenuBar";
import ShortcutsDialog from "./shell/ShortcutsDialog";
import {
  Viewer3DActionLog,
  Viewer3DFunctionCall,
  Viewer3DFunctionResult,
  Viewer3DGroupContext,
  Viewer3DSceneContext,
} from "../utils/viewer3DAi";

interface Booth3DViewerModalProps {
  isOpen: boolean;
  isActive?: boolean;
  /** Đưa tab này lên trước (Agent vừa ra lệnh cho mô hình này) */
  onRequestActivate?: () => void;
  onOpenConnectAgent?: () => void;
  sharedTabs?: DocTab[];
  onClose: () => void;
  session: Loaded3DSession | null;
  onSessionChange: (session: Loaded3DSession | null) => void;
  /** Số khối đang gắn quy cách, để hỏi lại trước khi đóng file */
  onTaggedCountChange?: (count: number) => void;
  onAddRenderImage?: (dataUrl: string) => void;
  onAddTechDrawings?: (drawings: { dataUrl: string; title: string }[]) => void;
  materialOptions?: string[];
  onSyncSpecsToManual?: (
    items: Array<{ name: string; sizeText: string; spec: ProductionSpecTag }>
  ) => void;
  darkStudio?: boolean;
  onToggleDarkStudio?: () => void;
}

interface ProjectedLabel {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}

/** Các thẻ trong hộp xuất file */
type ExportTab = "bvkt" | "cad";

/** Một hạng mục đang tick trong hộp xuất file */
interface PickedTarget {
  id: string;
  name: string;
  meshes: THREE.Mesh[];
  productionSpec?: string;
}

type SpecPinDisplayMode = "dots" | "selected" | "full" | "off";

interface ProjectedSpecPin {
  key: string;
  kind: "group" | "part";
  targetId: string;
  index: number;
  name: string;
  shortSpec: string;
  fullSummary: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  visible: boolean;
  isSelected: boolean;
}

interface MarqueeBoxState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  mode: MarqueeSelectMode;
}

/** Khối nào người dùng đã tự ẩn, bộ lọc quy cách và chế độ chỉ hiện một khối tại một thời điểm */
interface HideState {
  manual: string[];
  view: SpecView;
  isolated: Isolation | null;
  /** Góc nhìn lúc đó, để quay lại đúng chỗ đang xem */
  camera?: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
}
interface Isolation {
  name: string;
  uuids: string[];
  back: HideState;
}
/** Một lần gộp, tách, đổi tên: giữ cây nhóm cũ và đúng các tên, quy cách mà lần đó đã đổi */
interface TreeEdit {
  label: string;
  tree: GroupNode[];
  open: string | null;
  names: Record<string, string>;
  specs: Record<string, ProductionSpecTag | undefined>;
}
type Past = { hide: HideState } | { edit: TreeEdit };
const HISTORY = 50;
const TOAST = "rounded-[9px] border border-bar-line bg-bar px-4 py-2.5 text-xs font-medium text-bar-ink shadow-float max-w-[560px] text-center text-pretty";
const NO_LAYER_LABEL = "Không xếp layer";

interface EngineRefs {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  pmremTexture: THREE.Texture;
  modelRoot: THREE.Group;
  overallBoxGroup: THREE.Group;
  selectedBoxGroup: THREE.Group;
  /** Khung của nhóm đang mở */
  openBoxGroup: THREE.Group;
  measureGroup: THREE.Group;
  previewGroup: THREE.Group;
  /** Đường viền cạnh của mô hình */
  edgeGroup: THREE.Group;
  edges: EdgeLines | null;
  look: MaterialLook | null;
  displayMode: DisplayMode;
  setDisplayMode: (mode: DisplayMode) => void;
  /** Chạy một việc với mô hình ở dáng bình thường (không viền, không nhìn xuyên), rồi trả lại như cũ */
  withPlainLook: <T>(fn: () => T) => T;
  /** Đổi giữa phối cảnh và chiếu song song, giữ nguyên cỡ hình trên màn hình */
  setFov: (fov: number) => void;
  gridHelper: THREE.GridHelper;
  contactShadowMesh: THREE.Mesh;
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  raycaster: THREE.Raycaster;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  modelMeshes: THREE.Mesh[];
  modelMaxDim: number;
  modelCenter: THREE.Vector3;
  modelSize: THREE.Vector3;
  /** Góc nhìn có sẵn đang dùng; null khi người dùng đã tự xoay hoặc phóng */
  fitPreset: FitPreset | null;
  /** Đưa camera về góc nhìn có sẵn, căn đúng theo khung hình hiện tại */
  fitView: (preset: FitPreset, animate: boolean) => void;
  requestRender: () => void;
  startCameraTransition: (pos: THREE.Vector3, target: THREE.Vector3) => void;
  /** Nhảy thẳng tới góc nhìn đích, dùng khi cửa sổ bị che (trình duyệt ngừng chạy khung hình) */
  finishCameraTransition: () => void;
  cancelCameraTransition: () => void;
  clearSelectedHighlight: () => void;
  applySelectedHighlights: (meshes: THREE.Mesh[]) => void;
  rebuildMeasurementObjects: (
    items: MeasurementItem[],
    pendingA: { x: number; y: number; z: number } | null
  ) => void;
  updatePreviewMarker: (
    point: THREE.Vector3 | null,
    snapped: boolean,
    pendingA: { x: number; y: number; z: number } | null
  ) => void;
}

// Module-level reusable math objects (zero per-frame GC)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vHit = new THREE.Vector3();
const _vBest = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();
const _tmpBox = new THREE.Box3();
const _tmpSize = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function withHighResViewportExport<T>(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  fn: () => T
): T {
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevPixelRatio = renderer.getPixelRatio();
  const aspect = prevSize.y > 0 ? prevSize.x / prevSize.y : 16 / 9;
  const maxGlSize = renderer.capabilities?.maxTextureSize || 4096;
  const maxW = Math.min(3200, maxGlSize);
  const maxH = Math.min(2200, maxGlSize);
  const targetW = isSoftwareGl ? 1920 : 2560;

  let exportW = Math.min(maxW, Math.max(Math.round(prevSize.x * prevPixelRatio), targetW));
  let exportH = Math.max(1, Math.round(exportW / aspect));
  if (exportH > maxH) {
    exportH = maxH;
    exportW = Math.max(1, Math.round(exportH * aspect));
  }

  renderer.setPixelRatio(1);
  renderer.setSize(exportW, exportH, false);
  try {
    return fn();
  } finally {
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
  }
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((mat) => {
        for (const value of Object.values(mat)) {
          if (value && typeof value === "object" && (value as THREE.Texture).isTexture) {
            (value as THREE.Texture).dispose();
          }
        }
        mat.dispose();
      });
    }
  });
}

function formatMeshDisplayName(mesh: THREE.Mesh, index: number): string {
  const raw = (mesh.name || mesh.parent?.name || "").trim();
  if (!raw || raw === "Scene" || raw === "RootNode" || raw === "ROOT") {
    return `Khối #${index + 1}`;
  }
  return raw.replace(/_/g, " ");
}

/** Nền và lưới sàn của khung 3D, cùng tông với bảng màu trong index.css */
const VIEWPORT = {
  light: { bg: 0xe6ecf1, axis: 0x9fb0bf, grid: 0xcfd8e0 },
  dark: { bg: 0x141b23, axis: 0x4a5a6a, grid: 0x25303b },
};

const EMPTY_SPEC_DRAFT: ProductionSpecTag = {
  category: "van",
  material: "",
  finish: "",
  spec: "",
  quantity: 1,
  unit: "cái",
  note: "",
};

function guessSpecCategoryFromName(name: string): ProductionSpecCategoryId {
  const n = name.toLowerCase();
  if (/neon|led/.test(n)) return "led";
  if (/hộp đèn|hop den|lightbox|box|chữ nổi|chu noi|âm bảng/.test(n)) return "hop-den";
  if (/mockup|mock-up|mô hình|3d in|chai|hộp sản phẩm/.test(n)) return "mockup";
  if (/diecut|die-cut|logo|cutout|formex cnc|mica cnc/.test(n)) return "diecut";
  if (/khung|sắt|sat|frame|cổng|arch|backdrop|bạt|hiflex/.test(n)) return "khung-sat";
  if (/for?mex/.test(n)) return "fomex";
  return "van";
}

const SPEC_VIEW_OPTIONS: { id: SpecView; label: string; menu: string }[] = [
  { id: "all", label: "Hiện hết", menu: "Hiện hết" },
  { id: "untagged", label: "Ẩn đã gắn", menu: "Ẩn khối đã gắn quy cách" },
  { id: "tagged", label: "Chỉ đã gắn", menu: "Chỉ hiện khối đã gắn quy cách" },
];

/** Ẩn / hiện khối theo việc đã gắn quy cách sản xuất hay chưa */
/**
 * Mục đang chọn trong một dải lựa chọn (đơn vị, bộ lọc, kiểu xem): ô nổi trong rãnh chìm.
 * Màu xanh đặc để dành cho công cụ đang cầm và nút chính của màn hình.
 */
const PICKED = "picked";

function SpecViewSwitch({ value, onChange, tagged, total, inList = false }: { value: SpecView; onChange: (v: SpecView) => void; tagged: number; total: number; inList?: boolean }) {
  return (
    <div className="space-y-2">
      <div className={`flex items-baseline justify-between text-xs ${inList ? "max-md:hidden" : ""}`}>
        {inList ? <span className="text-ink-secondary">Đã gắn quy cách</span> : <span className="text-[13.5px] font-semibold text-ink">Quy cách sản xuất</span>}
        <span className="tabular-nums font-semibold text-ink">
          {!inList && <span className="font-normal text-ink-secondary">Đã gắn </span>}
          {tagged}/{total} nhóm
        </span>
      </div>
      {!inList && (
        <div className="h-1.5 rounded-full bg-track overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-success transition-[width] duration-200" style={{ width: `${total ? Math.min(100, (tagged / total) * 100) : 0}%` }} />
        </div>
      )}
      <div role="group" aria-label="Ẩn hiện khối đã gắn quy cách" className="seg [&>button]:flex-1 [&>button]:!px-1">
        {SPEC_VIEW_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            disabled={o.id !== "all" && tagged === 0}
            title={o.id !== "all" && tagged === 0 ? "Gắn quy cách cho ít nhất một khối trước" : o.menu}
            onClick={() => onChange(o.id)}
            className={`disabled:opacity-45 disabled:cursor-not-allowed ${value === o.id ? PICKED : ""}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Kích thước ghi rõ Rộng / Cao / Sâu, thợ đọc khỏi phải đoán W, H, D. */
function SizeReadout({ rawSize, sourceScale, unit }: { rawSize: RawSize3D; sourceScale: SourceScale; unit: DisplayUnit }) {
  return (
    <dl className="grid grid-cols-3 gap-px rounded-[8px] overflow-hidden border border-line bg-line">
      {([["Rộng", rawSize.x], ["Cao", rawSize.y], ["Sâu", rawSize.z]] as const).map(([label, raw]) => (
        <div key={label} className="min-w-0 bg-surface-subtle px-2.5 py-2">
          <dt className="text-xs text-ink-muted">{label}</dt>
          <dd className="truncate tabular-nums text-[17px] leading-tight font-semibold tracking-[-0.01em] text-ink" title={formatLength(raw, sourceScale, unit)}>
            {formatNumber(convertSceneValue(raw, sourceScale, unit), unit)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Booth3DViewerModal({
  isOpen,
  isActive = true,
  onRequestActivate,
  onOpenConnectAgent,
  sharedTabs,
  onClose,
  session,
  onSessionChange,
  onTaggedCountChange,
  onAddRenderImage,
  onAddTechDrawings,
  materialOptions = [],
  onSyncSpecsToManual,
  darkStudio: darkStudioProp,
  onToggleDarkStudio,
}: Booth3DViewerModalProps) {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<EngineRefs | null>(null);

  // Model & UI state
  const [modelName, setModelName] = useState<string>("");
  const [overallRawSize, setOverallRawSize] = useState<RawSize3D | null>(null);
  const [parts, setParts] = useState<PartInfo[]>([]);
  /** Cây nhóm của mô hình (nhóm lồng trong nhóm), và nhóm đang mở vào bên trong */
  const [groupTree, setGroupTree] = useState<GroupNode[]>([]);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedPartUuids, setSelectedPartUuids] = useState<string[]>([]);
  const [selectByGroup, setSelectByGroup] = useState<boolean>(true);
  const [partsDrawerTab, setPartsDrawerTab] = useState<"group" | "mesh" | "layer">("group");
  const [renamingTarget, setRenamingTarget] = useState<{
    kind: "group" | "part";
    id: string;
    source: "bar" | "drawer" | "ortho";
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>("");
  const [loadingModel, setLoadingModel] = useState<boolean>(false);
  const [loadingFile, setLoadingFile] = useState<{ name?: string; bytes: number }>({ bytes: 0 });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [webglLost, setWebglLost] = useState<boolean>(false);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  // Units & scale
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>("mm");
  const [sourceScale, setSourceScale] = useState<SourceScale>("m");

  // Tools & display options
  const [toolMode, setToolMode] = useState<ToolMode>("orbit");
  const [axisLock, setAxisLock] = useState<AxisLock>("none");
  const [snapToVertex, setSnapToVertex] = useState<boolean>(true);
  const [showOverallBox, setShowOverallBox] = useState<boolean>(false);
  const [displayMode, setDisplayMode] = useState<DisplayMode>("edges");
  const [parallelView, setParallelView] = useState<boolean>(false);
  /** Menu nổi trong khung 3D: chuột phải trên khối, hoặc nút "Kiểu xem" */
  const [viewportMenu, setViewportMenu] = useState<{ kind: "object" | "view"; x: number; y: number } | null>(null);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [localDarkStudio, setLocalDarkStudio] = useState<boolean>(true);
  const darkStudio = darkStudioProp ?? localDarkStudio;
  const toggleDarkStudio = useCallback(() => {
    if (onToggleDarkStudio) {
      onToggleDarkStudio();
    } else {
      setLocalDarkStudio((v) => !v);
    }
  }, [onToggleDarkStudio]);
  const setDarkStudio = useCallback(
    (next: boolean) => {
      if (onToggleDarkStudio) {
        if (next !== darkStudio) onToggleDarkStudio();
      } else {
        setLocalDarkStudio(next);
      }
    },
    [onToggleDarkStudio, darkStudio]
  );
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  // Màn hình hẹp: bảng thuộc tính là tấm nổi, mặc định đóng để hình 3D có đủ chỗ.
  const compactScreen = useMediaQuery(COMPACT_SCREEN);
  const [compactPanelOpen, setCompactPanelOpen] = useState<boolean>(false);
  const [rightInspectorTab, setRightInspectorTab] = useState<"properties" | "outliner">("properties");
  const [outlinerSearch, setOutlinerSearch] = useState<string>("");
  const [showPartsDrawer, setShowPartsDrawer] = useState<boolean>(false);
  const [showMeasureList, setShowMeasureList] = useState<boolean>(false);

  useEffect(() => {
    if (showPartsDrawer || showMeasureList) {
      setRightInspectorTab("outliner");
      setDockCollapsed(false);
      setCompactPanelOpen(true);
    }
  }, [showPartsDrawer, showMeasureList]);
  const [showCaptureMenu, setShowCaptureMenu] = useState<boolean>(false);
  const [showOrthoModal, setShowOrthoModal] = useState<boolean>(false);

  // BVKT Orthographic & PDF Export Config (defaults to exporting by 3D Group)
  const [orthoUnitMode, setOrthoUnitMode] = useState<"group" | "mesh">("group");
  const [orthoIncludeOverall, setOrthoIncludeOverall] = useState<boolean>(true);
  const [orthoSelectedGroupIds, setOrthoSelectedGroupIds] = useState<string[]>([]);
  const [orthoSelectedPartUuids, setOrthoSelectedPartUuids] = useState<string[]>([]);
  const [orthoGroupParts, setOrthoGroupParts] = useState<boolean>(false);
  const [orthoClusterName, setOrthoClusterName] = useState<string>("Cụm chi tiết đã chọn");
  const [orthoLayoutMode, setOrthoLayoutMode] = useState<OrthoLayoutMode>("combined2x2");
  const [orthoIncludeCover, setOrthoIncludeCover] = useState<boolean>(true);
  const [orthoPartSearch, setOrthoPartSearch] = useState<string>("");
  const [exportingOrtho, setExportingOrtho] = useState<boolean>(false);
  const [cadRequest, setCadRequest] = useState<DrawingRequest | null>(null);
  const [bvktPreviewSession, setBvktPreviewSession] =
    useState<BvktPreviewSession | null>(null);

  const [exportModalTab, setExportModalTab] = useState<ExportTab>("bvkt");

  // 3D Production Specification Tagging (keyed by "group:<id>" or "part:<uuid>")
  const [specMap, setSpecMap] = useState<Record<string, ProductionSpecTag>>({});
  const [specPinMode, setSpecPinMode] = useState<SpecPinDisplayMode>("dots");
  const [hoveredSpecPinKey, setHoveredSpecPinKey] = useState<string | null>(null);
  const [showSpecPinModeMenu, setShowSpecPinModeMenu] = useState<boolean>(false);
  const showSpecPins = specPinMode !== "off";
  const setShowSpecPins = useCallback(
    (next: boolean | ((v: boolean) => boolean)) => {
      setSpecPinMode((curr) => {
        const nextBool = typeof next === "function" ? next(curr !== "off") : next;
        return nextBool ? (curr === "off" ? "dots" : curr) : "off";
      });
    },
    []
  );
  const [projectedSpecPins, setProjectedSpecPins] = useState<ProjectedSpecPin[]>([]);
  const [specEditorTarget, setSpecEditorTarget] = useState<{
    keys: string[];
    title: string;
    sizeText: string;
    heightMm: number;
  } | null>(null);
  const [specDraft, setSpecDraft] = useState<ProductionSpecTag>(EMPTY_SPEC_DRAFT);
  const [specTargetNameDraft, setSpecTargetNameDraft] = useState<string>("");
  const [specCategoryFilter, setSpecCategoryFilter] =
    useState<ProductionSpecCategoryId>("van");
  const [specPresetSearch, setSpecPresetSearch] = useState<string>("");
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  // Measurements
  const [measurements, setMeasurements] = useState<MeasurementItem[]>([]);
  const [pendingPointA, setPendingPointA] = useState<{ x: number; y: number; z: number } | null>(null);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const [hoverSnapped, setHoverSnapped] = useState<boolean>(false);
  const [marqueeBox, setMarqueeBox] = useState<MarqueeBoxState | null>(null);

  // Rhino-style View-Based 3D Viewport Markups
  const [savedMarkups, setSavedMarkups] = useState<SavedViewportMarkup[]>([]);
  const [showMarkupsDrawer, setShowMarkupsDrawer] = useState<boolean>(false);
  const [activePassiveMarkupId, setActivePassiveMarkupId] = useState<string | null>(null);
  const [editingMarkupId, setEditingMarkupId] = useState<string | null>(null);
  const [editingMarkupName, setEditingMarkupName] = useState<string>("Ghi chú 01");
  const [activeMarkupItems, setActiveMarkupItems] = useState<MarkupItem[]>([]);
  const [exportingMarkups, setExportingMarkups] = useState<boolean>(false);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Embedded 3D AI Assistant & Mesh Visibility / Isolation
  const [showAiChat, setShowAiChat] = useState<boolean>(false);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState<boolean>(false);
  const [showShortcutsDialog, setShowShortcutsDialog] = useState<boolean>(false);
  const [hiddenPartUuids, setHiddenPartUuids] = useState<string[]>([]);
  /** Đang chỉ hiện một phần mô hình: tên phần đó và trạng thái trước lúc bật, để trả lại y như cũ */
  const [isolated, setIsolated] = useState<Isolation | null>(null);
  const isolatedRef = useRef<Isolation | null>(null);
  isolatedRef.current = isolated;
  /** Các lần ẩn hiện, gộp, tách nhóm trước đó cho Ctrl+Z, và các lần vừa hoàn tác cho Ctrl+Y */
  const pastRef = useRef<Past[]>([]);
  const futureRef = useRef<Past[]>([]);
  // Bộ lọc theo quy cách; phần người dùng tự ẩn được giữ riêng để tắt lọc là trả lại đúng như cũ
  const [specView, setSpecView] = useState<SpecView>("all");
  const manualHiddenRef = useRef<string[]>([]);
  const specViewRef = useRef<SpecView>(specView);
  specViewRef.current = specView;
  const specHiddenRef = useRef<string[]>([]);
  /** Tên và nhóm đúng như file gốc, để biết người dùng đã sửa gì */

  const treeIndex = useMemo(() => indexTree(groupTree), [groupTree]);
  const readNode = useMemo(() => nodeInfoReader(new Map(parts.map((p) => [p.uuid, p]))), [parts]);
  /** Các khối ngoài cùng của mô hình */
  const allGroups = useMemo<ModelGroupInfo[]>(() => groupTree.map(readNode), [groupTree, readNode]);
  /** Khối ngoài cùng và mọi nhóm nằm sâu bên trong */
  const everyGroup = useMemo<ModelGroupInfo[]>(
    () => [...treeIndex.byId.values()].filter((n) => n.children || treeIndex.parent.get(n.id) === null).map(readNode),
    [treeIndex, readNode]
  );
  const groupById = useCallback(
    (id: string): ModelGroupInfo | undefined => {
      const node = treeIndex.byId.get(id);
      return node && readNode(node);
    },
    [treeIndex, readNode]
  );

  /** Các layer trong file gốc; rỗng khi file không chia layer. Tên rỗng = chi tiết không nằm trên layer nào */
  const layerNames = useMemo(() => {
    const names = [...new Set(parts.map((p) => p.layer ?? ""))];
    return names.some(Boolean) ? names.sort((a, b) => Number(!a) - Number(!b) || a.localeCompare(b, "vi", { numeric: true })) : [];
  }, [parts]);

  const selectedPartUuidSet = useMemo(
    () => new Set(selectedPartUuids),
    [selectedPartUuids]
  );

  const activePassiveMarkup = useMemo(
    () =>
      activePassiveMarkupId
        ? savedMarkups.find((m) => m.id === activePassiveMarkupId) ?? null
        : null,
    [activePassiveMarkupId, savedMarkups]
  );

  // Mutable refs for event handlers inside the stable Three.js effect
  const toolModeRef = useRef<ToolMode>(toolMode);
  const axisLockRef = useRef<AxisLock>(axisLock);
  const snapToVertexRef = useRef<boolean>(snapToVertex);
  const pendingPointARef = useRef<{ x: number; y: number; z: number } | null>(pendingPointA);
  const measurementsRef = useRef<MeasurementItem[]>(measurements);
  const selectedPartUuidsRef = useRef<string[]>(selectedPartUuids);
  const selectByGroupRef = useRef<boolean>(selectByGroup);
  const allGroupsRef = useRef<ModelGroupInfo[]>(allGroups);
  const everyGroupRef = useRef<ModelGroupInfo[]>(everyGroup);
  const treeIndexRef = useRef<TreeIndex>(treeIndex);
  const openGroupIdRef = useRef<string | null>(openGroupId);
  const partsRef = useRef<PartInfo[]>(parts);
  const specMapRef = useRef<Record<string, ProductionSpecTag>>(specMap);
  const specPinModeRef = useRef<SpecPinDisplayMode>(specPinMode);
  const activePassiveMarkupIdRef = useRef<string | null>(activePassiveMarkupId);
  const hiddenPartUuidsRef = useRef<string[]>(hiddenPartUuids);
  const savedMarkupsRef = useRef<SavedViewportMarkup[]>(savedMarkups);

  toolModeRef.current = toolMode;
  axisLockRef.current = axisLock;
  snapToVertexRef.current = snapToVertex;
  pendingPointARef.current = pendingPointA;
  measurementsRef.current = measurements;
  selectedPartUuidsRef.current = selectedPartUuids;
  selectByGroupRef.current = selectByGroup;
  allGroupsRef.current = allGroups;
  everyGroupRef.current = everyGroup;
  treeIndexRef.current = treeIndex;
  openGroupIdRef.current = openGroupId;
  hiddenPartUuidsRef.current = hiddenPartUuids;
  savedMarkupsRef.current = savedMarkups;
  partsRef.current = parts;
  specMapRef.current = specMap;
  specPinModeRef.current = specPinMode;
  activePassiveMarkupIdRef.current = activePassiveMarkupId;

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
      // Câu dài cần thêm thời gian để đọc kịp
    }, Math.max(2400, message.length * 60));
  }, []);

  const handleCopy = useCallback(
    async (text: string, key: string) => {
      const ok = await copyToClipboard(text);
      if (ok) {
        setCopiedKey(key);
        showToast(`Đã sao chép: ${text}`);
        window.setTimeout(() => {
          setCopiedKey((curr) => (curr === key ? null : curr));
        }, 1600);
      }
    },
    [showToast]
  );

  const selectedParts = useMemo(() => {
    if (selectedPartUuids.length === 0) return [];
    const partMap = new Map(parts.map((p) => [p.uuid, p]));
    return selectedPartUuids
      .map((uuid) => partMap.get(uuid))
      .filter((p): p is PartInfo => Boolean(p));
  }, [parts, selectedPartUuids]);

  /** Vùng chọn quy về các khối to nhất được chọn trọn vẹn */
  const selectedNodes = useMemo(() => coverNodes(treeIndex, selectedPartUuids), [treeIndex, selectedPartUuids]);
  const selectedCompleteGroups = useMemo<ModelGroupInfo[]>(() => selectedNodes.map(readNode), [selectedNodes, readNode]);
  /** Có nhóm hoặc khối ngoài cùng trong vùng chọn; không có thì đang chọn chi tiết lẻ bên trong một nhóm */
  const selectionMatchesExactGroups = useMemo(
    () => selectedNodes.some((n) => n.children || treeIndex.parent.get(n.id) === null),
    [selectedNodes, treeIndex]
  );

  const selectedCombinedInfo = useMemo(() => {
    if (selectedParts.length === 0) return null;
    if (selectedParts.length === 1) {
      return {
        rawSize: selectedParts[0].rawSize,
        rawMinY: selectedParts[0].rawMinY,
      };
    }
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (const p of selectedParts) {
      const hx = p.rawSize.x * 0.5;
      const hy = p.rawSize.y * 0.5;
      const hz = p.rawSize.z * 0.5;
      minX = Math.min(minX, p.rawCenter.x - hx);
      maxX = Math.max(maxX, p.rawCenter.x + hx);
      minY = Math.min(minY, p.rawCenter.y - hy);
      maxY = Math.max(maxY, p.rawCenter.y + hy);
      minZ = Math.min(minZ, p.rawCenter.z - hz);
      maxZ = Math.max(maxZ, p.rawCenter.z + hz);
    }

    return {
      rawSize: {
        x: Math.max(0, maxX - minX),
        y: Math.max(0, maxY - minY),
        z: Math.max(0, maxZ - minZ),
      },
      rawMinY: Math.max(0, minY),
    };
  }, [selectedParts]);

  // Project 3D measurement midpoints AND 3D Production Spec pins to 2D overlay coordinates
  const syncProjectedLabels = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const rect = engine.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const items = measurementsRef.current;
    if (items.length === 0) {
      setProjectedLabels((prev) => (prev.length === 0 ? prev : []));
    } else {
      const next: ProjectedLabel[] = items.map((m) => {
        _vMid.set(
          (m.pointA.x + m.pointB.x) * 0.5,
          (m.pointA.y + m.pointB.y) * 0.5,
          (m.pointA.z + m.pointB.z) * 0.5
        );
        _vMid.project(engine.camera);
        const visible = _vMid.z >= -1 && _vMid.z <= 1;
        return {
          id: m.id,
          x: ((_vMid.x + 1) * 0.5) * rect.width,
          y: ((-_vMid.y + 1) * 0.5) * rect.height,
          visible,
        };
      });
      setProjectedLabels(next);
    }

    const currSpecs = specMapRef.current;
    const specEntries = Object.entries(currSpecs);
    const activePinMode = specPinModeRef.current;
    if (activePinMode === "off" || specEntries.length === 0) {
      setProjectedSpecPins((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const groupsList = everyGroupRef.current;
    const partsList = partsRef.current;
    const hiddenSet = new Set(hiddenPartUuidsRef.current);
    const selectedSet = new Set(selectedPartUuidsRef.current);
    const nextPins: ProjectedSpecPin[] = [];
    let pinIdx = 0;

    for (const [key, tag] of specEntries) {
      const fullSummary = formatSpecSummary(tag);
      if (!fullSummary) continue;

      let kind: "group" | "part" = "group";
      let targetId = "";
      let name = "";
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let found = false;
      let isSelected = false;

      if (key.startsWith("group:")) {
        targetId = key.slice(6);
        const grp = groupsList.find((g) => g.id === targetId);
        if (grp) {
          // Skip groups whose meshes are all currently hidden
          const hasVisibleMesh = grp.meshUuids.some((u) => !hiddenSet.has(u));
          if (!hasVisibleMesh) continue;
          kind = "group";
          name = grp.name;
          cx = grp.rawCenter.x;
          cy = grp.rawMinY + grp.rawSize.y * 0.85;
          cz = grp.rawCenter.z;
          isSelected = grp.meshUuids.some((u) => selectedSet.has(u));
          found = true;
        }
      } else if (key.startsWith("part:")) {
        targetId = key.slice(5);
        if (hiddenSet.has(targetId)) continue;
        const part = partsList.find((p) => p.uuid === targetId);
        if (part) {
          kind = "part";
          name = part.name;
          cx = part.rawCenter.x;
          cy = part.rawMinY + part.rawSize.y * 0.85;
          cz = part.rawCenter.z;
          isSelected = selectedSet.has(part.uuid);
          found = true;
        }
      }

      if (!found) continue;
      pinIdx += 1;

      // In "selected" mode, only keep pins belonging to the currently selected group(s)/part(s)
      if (activePinMode === "selected" && !isSelected) continue;

      _vMid.set(cx, cy, cz).project(engine.camera);
      const visible = _vMid.z >= -1 && _vMid.z <= 1;
      const shortSpec = (tag.material || tag.finish || tag.spec || tag.note).trim();
      const px = ((_vMid.x + 1) * 0.5) * rect.width;
      const py = ((-_vMid.y + 1) * 0.5) * rect.height;

      nextPins.push({
        key,
        kind,
        targetId,
        index: pinIdx,
        name,
        shortSpec: shortSpec.length > 26 ? `${shortSpec.slice(0, 25)}…` : shortSpec,
        fullSummary,
        anchorX: px,
        anchorY: py,
        x: px,
        y: py,
        visible,
        isSelected,
      });
    }

    // 2D spatial de-overlapping so nearby pins fan out neatly instead of piling on top of each other
    const visiblePins = nextPins.filter((p) => p.visible);
    if (visiblePins.length > 1) {
      const minX = 32;
      const maxX = Math.max(64, rect.width - 32);
      const minY = 72;
      const maxY = Math.max(120, rect.height - 96);

      if (activePinMode === "dots") {
        const minDist = 26;
        for (let iter = 0; iter < 5; iter++) {
          for (let i = 0; i < visiblePins.length; i++) {
            for (let j = i + 1; j < visiblePins.length; j++) {
              const a = visiblePins[i];
              const b = visiblePins[j];
              let dx = b.x - a.x;
              let dy = b.y - a.y;
              let dist = Math.hypot(dx, dy);
              if (dist < minDist) {
                if (dist < 0.01) {
                  // Deterministic radial spread for exact coincident anchors
                  const angle = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
                  dx = Math.cos(angle);
                  dy = Math.sin(angle);
                  dist = 1;
                }
                const push = (minDist - dist) * 0.52;
                const nx = (dx / dist) * push;
                const ny = (dy / dist) * push;
                a.x = Math.max(minX, Math.min(maxX, a.x - nx));
                a.y = Math.max(minY, Math.min(maxY, a.y - ny));
                b.x = Math.max(minX, Math.min(maxX, b.x + nx));
                b.y = Math.max(minY, Math.min(maxY, b.y + ny));
              }
            }
          }
        }
      } else if (activePinMode === "full") {
        // Box separation for full-width pills
        const pillW = 216;
        const pillH = 28;
        const sorted = [...visiblePins].sort((a, b) => a.y - b.y);
        for (let iter = 0; iter < 4; iter++) {
          for (let i = 0; i < sorted.length; i++) {
            for (let j = i + 1; j < sorted.length; j++) {
              const a = sorted[i];
              const b = sorted[j];
              const overlapX = pillW - Math.abs(b.x - a.x);
              const overlapY = pillH - Math.abs(b.y - a.y);
              if (overlapX > 0 && overlapY > 0) {
                const shiftY = overlapY * 0.54;
                a.y = Math.max(minY, a.y - shiftY);
                b.y = Math.min(maxY, b.y + shiftY);
              }
            }
          }
        }
      }
    }

    setProjectedSpecPins(nextPins);
  }, []);

  // Apply camera presets smoothly
  const goToCameraPreset = useCallback((preset: CameraPreset) => {
    const engine = engineRef.current;
    if (!engine) return;

    engine.fitView(preset, true);
  }, []);

  const detachProxyRef = useRef<(() => void) | null>(null);
  // Định nghĩa ở phía dưới, phím tắt và menu chuột phải gọi qua đây
  const toggleIsolateRef = useRef<() => void>(() => undefined);
  const undoRef = useRef<() => void>(() => undefined);
  const redoRef = useRef<() => void>(() => undefined);
  const groupRef = useRef<() => void>(() => undefined);
  const ungroupRef = useRef<() => void>(() => undefined);
  const focusOnRef = useRef<(uuids: string[], close?: boolean) => void>(() => undefined);

  // Mount and populate a loaded Three.js model group
  const mountLoadedObject = useCallback(
    (object: THREE.Object3D, name: string) => {
      const engine = engineRef.current;
      if (!engine) return 0;

      // Clear previous model & overlays
      engine.clearSelectedHighlight();
      detachProxyRef.current?.();
      detachProxyRef.current = null;
      while (engine.modelRoot.children.length > 0) {
        const child = engine.modelRoot.children[0];
        engine.modelRoot.remove(child);
        disposeObjectTree(child);
      }
      while (engine.overallBoxGroup.children.length > 0) {
        const child = engine.overallBoxGroup.children[0];
        engine.overallBoxGroup.remove(child);
        disposeObjectTree(child);
      }

      selectedPartUuidsRef.current = [];
      setSelectedPartUuids([]);
      hiddenPartUuidsRef.current = [];
      manualHiddenRef.current = [];
      specHiddenRef.current = [];
      pastRef.current = [];
      futureRef.current = [];
      setIsolated(null);
      setViewportMenu(null);
      setSpecView("all");
      setOpenGroupId(null);
      setExpandedIds(new Set());
      setRenamingTarget(null);
      setRenameDraft("");
      setOrthoSelectedGroupIds([]);
      setOrthoSelectedPartUuids([]);
      setOrthoIncludeOverall(true);
      setMeasurements([]);
      setPendingPointA(null);
      setProjectedLabels([]);
      setLoadError(null);

      // Khối đang tắt trong file gốc: mở ra vẫn tắt và không tính vào kích thước tổng
      const hiddenInFile = takeHidden(object);
      const layers = layersOf(object);
      object.updateMatrixWorld(true);
      const measureShown = (box: THREE.Box3) => {
        const every: THREE.Mesh[] = [];
        object.traverse((o) => (o as THREE.Mesh).isMesh && every.push(o as THREE.Mesh));
        const shown = every.filter((m) => !hiddenInFile.has(m.uuid));
        if (shown.length === 0) hiddenInFile.clear();
        box.makeEmpty();
        const one = new THREE.Box3();
        for (const m of shown.length > 0 ? shown : every) box.union(one.setFromObject(m));
        return box;
      };
      measureShown(_tmpBox);

      if (_tmpBox.isEmpty()) {
        setLoadError("File 3D không có hình khối (mesh) hợp lệ để hiển thị.");
        return 0;
      }

      _tmpBox.getSize(_tmpSize);
      _tmpBox.getCenter(_tmpCenter);

      // Center on XZ and place bottom flush on floor Y = 0
      object.position.x -= _tmpCenter.x;
      object.position.z -= _tmpCenter.z;
      object.position.y -= _tmpBox.min.y;

      engine.modelRoot.add(object);
      engine.modelRoot.updateMatrixWorld(true);

      // Recalculate box after grounding
      const groundedBox = measureShown(new THREE.Box3());
      const size = groundedBox.getSize(new THREE.Vector3());
      const center = groundedBox.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.1);

      engine.modelMaxDim = maxDim;
      engine.modelCenter.copy(center);
      engine.modelSize.copy(size);

      // Collect selectable meshes & PartInfo
      const meshes: THREE.Mesh[] = [];
      const collectedParts: PartInfo[] = [];

      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) {
          mesh.castShadow = !engine.isSoftwareGl;
          mesh.receiveShadow = !engine.isSoftwareGl;
          meshes.push(mesh);

          const mBox = new THREE.Box3().setFromObject(mesh);
          if (!mBox.isEmpty()) {
            const mSize = mBox.getSize(new THREE.Vector3());
            const mCenter = mBox.getCenter(new THREE.Vector3());
            const posAttr = mesh.geometry.attributes.position;
            const triCount = mesh.geometry.index
              ? Math.floor(mesh.geometry.index.count / 3)
              : posAttr
              ? Math.floor(posAttr.count / 3)
              : 0;

            collectedParts.push({
              uuid: mesh.uuid,
              name: formatMeshDisplayName(mesh, collectedParts.length),
              rawSize: { x: mSize.x, y: mSize.y, z: mSize.z },
              rawMinY: Math.max(0, mBox.min.y),
              rawCenter: { x: mCenter.x, y: mCenter.y, z: mCenter.z },
              triangleCount: triCount,
              layer: layers.get(mesh.uuid),
            });
          }
        }
      });

      engine.modelMeshes = meshes;
      for (const m of meshes) m.visible = !hiddenInFile.has(m.uuid);
      manualHiddenRef.current = [...hiddenInFile];
      hiddenPartUuidsRef.current = [...hiddenInFile];
      setHiddenPartUuids([...hiddenInFile]);
      engine.edges?.dispose();
      engine.edges = new EdgeLines(meshes, () => engine.setDisplayMode(engine.displayMode));
      engine.edgeGroup.add(engine.edges.lines);
      engine.look = new MaterialLook(meshes);
      engine.setDisplayMode(engine.displayMode);
      detachProxyRef.current = attachInstancedProxy(engine.scene, object, engine.requestRender);

      // Overall bounding box helper
      const boxHelper = new THREE.Box3Helper(groundedBox, new THREE.Color(0x2563eb));
      engine.overallBoxGroup.add(boxHelper);

      // Adapt camera clipping, grid, shadow frustum, and contact shadow to model scale
      engine.setFov(engine.camera.fov);

      // Rebuild floor grid to fit model footprint cleanly
      engine.scene.remove(engine.gridHelper);
      engine.gridHelper.geometry.dispose();
      const oldGridMat = engine.gridHelper.material;
      if (Array.isArray(oldGridMat)) oldGridMat.forEach((m) => m.dispose());
      else oldGridMat.dispose();

      const gridSize = Math.ceil(maxDim * 3.2);
      const gridDivisions = 24;
      const newGrid = new THREE.GridHelper(
        gridSize,
        gridDivisions,
        (darkStudio ? VIEWPORT.dark : VIEWPORT.light).axis,
        (darkStudio ? VIEWPORT.dark : VIEWPORT.light).grid
      );
      newGrid.position.y = -0.001 * maxDim;
      newGrid.visible = showGrid;
      engine.gridHelper = newGrid;
      engine.scene.add(newGrid);

      // Adapt contact shadow plane
      const shadowExtent = Math.max(size.x, size.z) * 1.45;
      engine.contactShadowMesh.scale.set(shadowExtent, shadowExtent, 1);
      engine.contactShadowMesh.position.set(center.x, -0.002 * maxDim, center.z);

      // Adapt key light & shadow frustum
      engine.keyLight.position.set(maxDim * 1.4, maxDim * 2.2, maxDim * 1.6);
      const d = maxDim * 1.3;
      engine.keyLight.shadow.camera.left = -d;
      engine.keyLight.shadow.camera.right = d;
      engine.keyLight.shadow.camera.top = d;
      engine.keyLight.shadow.camera.bottom = -d;
      engine.keyLight.shadow.camera.near = maxDim * 0.1;
      engine.keyLight.shadow.camera.far = maxDim * 8;
      engine.keyLight.shadow.camera.updateProjectionMatrix();

      engine.rimLight.position.set(-maxDim * 1.5, maxDim * 1.2, -maxDim * 1.6);

      // Position camera smoothly on ISO view
      engine.fitView("iso", false);

      const { tree, leafNames } = buildGroupTree(object, extractModelGroups(object));

      setModelName(name);
      setOverallRawSize({ x: size.x, y: size.y, z: size.z });
      // Mỗi lần mở là một lần làm mới: không lấy lại quy cách, tên hay nhóm của lần trước
      setParts(collectedParts.map((p) => ({ ...p, name: leafNames.get(p.uuid) ?? p.name })));
      setGroupTree(tree);
      setSpecMap({});
      setSpecEditorTarget(null);
      setSavedMarkups(loadSavedMarkups(name));
      setActivePassiveMarkupId(null);
      setEditingMarkupId(null);
      setActiveMarkupItems([]);
      setShowMarkupsDrawer(false);
      setPartsDrawerTab("group");
      engine.requestRender();
      return hiddenInFile.size;
    },
    [darkStudio, showGrid]
  );

  // Load demo booth
  const loadDemoBooth = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setLoadingModel(true);
    setLoadError(null);
    try {
      const demo = createDemoBoothModel(engine.isSoftwareGl, engine.maxAnisotropy);
      setSourceScale("m");
      mountLoadedObject(demo, "Booth Mẫu 3×3m (Demo)");
      onSessionChange({ kind: "demo", name: "Booth Mẫu 3×3m (Demo)" });
      showToast("Đã tải mô hình Booth mẫu 3000 × 2800 × 3000 mm");
    } catch (err) {
      console.error("Failed to create demo booth:", err);
      setLoadError("Không thể khởi tạo mô hình mẫu.");
    } finally {
      setLoadingModel(false);
    }
  }, [mountLoadedObject, onSessionChange, showToast]);

  // Load user-selected 3D files (SKP, GLB, GLTF, FBX, OBJ+MTL, 3DM, DAE, STL, 3MF, USDZ, 3DS, ZIP, etc.)
  const loadFiles = useCallback(
    async (fileList: File[] | FileList) => {
      const engine = engineRef.current;
      if (!engine) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setLoadingModel(true);
      setLoadingFile({ name: files[0].name, bytes: files.reduce((sum, f) => sum + f.size, 0) });
      setLoadError(null);

      try {
        const loaded = await load3DModelFromFiles(files);
        setSourceScale(loaded.suggestedScale);
        const offInFile = mountLoadedObject(loaded.scene, loaded.fileName);
        if (offInFile > 0) {
          const text = `File gốc đang tắt ${offInFile} chi tiết nên app cũng ẩn theo`;
          loaded.notice = loaded.notice ? `${loaded.notice}. ${text}` : text;
        }
        onSessionChange({ kind: "files", name: loaded.fileName, files });
        showToast(
          loaded.format === "skp"
            ? `Đã mở file SketchUp: ${loaded.fileName} (tự quy đổi chuẩn mm)${loaded.notice ? `. ${loaded.notice}` : ""}`
            : `Đã nạp mô hình .${loaded.format.toUpperCase()}: ${loaded.fileName} (tỷ lệ 1u = 1${loaded.suggestedScale})${
                loaded.scaleUncertain
                  ? " — file không ghi đơn vị, hãy đối chiếu kích thước, nếu sai thì đổi ô File vẽ theo"
                  : ""
              }${loaded.notice ? `. ${loaded.notice}` : ""}`
        );
      } catch (err) {
        console.error("3D load error:", err);
        setLoadError(
          err instanceof Error
            ? err.message
            : `Không thể đọc file 3D này. Hỗ trợ: ${SUPPORTED_3D_SHORT_LABEL}`
        );
      } finally {
        setLoadingModel(false);
      }
    },
    [mountLoadedObject, onSessionChange, showToast]
  );

  // Initialize Three.js WebGL Engine once when modal opens
  useEffect(() => {
    if (!isOpen || !canvasMountRef.current) return;

    const container = canvasMountRef.current;
    const isSoftwareGl = detectSoftwareWebGL();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    // false: chỉ đổi số điểm ảnh, không ghi cứng px vào style. Nếu ghi cứng, khi khung co lại
    // (mở bảng thuộc tính, xoay máy) hình 3D bị kéo giãn vì CSS vẫn giữ cỡ cũ.
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(VIEWPORT.light.bg);

    // Mandatory studio environment reflections (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const pmremTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = pmremTexture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(FOV_PERSPECTIVE, width / height, 0.05, 500);
    camera.position.set(4.5, 3.2, 5.2);
    const project = camera.updateProjectionMatrix;
    camera.updateProjectionMatrix = function () {
      if (engineRef.current) Object.assign(this, clipRange(this.position.distanceTo(engineRef.current.modelCenter), engineRef.current.modelMaxDim));
      project.call(this);
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    // Lăn chuột thì phóng vào chỗ con trỏ đang chỉ, như SketchUp và Rhino
    controls.zoomToCursor = true;
    controls.target.set(0, 1.2, 0);
    controls.update();

    // 3-Point Architectural Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0xdbe2ea, 0.85);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.45);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0ecff, 0.55);
    rimLight.position.set(-6, 5, -6);
    scene.add(rimLight);

    // Floor Grid & Contact Shadow Plane
    const gridHelper = new THREE.GridHelper(12, 24, VIEWPORT.light.axis, VIEWPORT.light.grid);
    gridHelper.position.y = -0.003;
    scene.add(gridHelper);

    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    const contactShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat);
    contactShadowMesh.rotation.x = -Math.PI / 2;
    contactShadowMesh.position.y = -0.006;
    contactShadowMesh.scale.set(5, 5, 1);
    scene.add(contactShadowMesh);

    // Scene Hierarchy Groups
    const modelRoot = new THREE.Group();
    const overallBoxGroup = new THREE.Group();
    overallBoxGroup.visible = false;
    const selectedBoxGroup = new THREE.Group();
    const openBoxGroup = new THREE.Group();
    const measureGroup = new THREE.Group();
    const previewGroup = new THREE.Group();
    const edgeGroup = new THREE.Group();
    scene.add(modelRoot, edgeGroup, overallBoxGroup, selectedBoxGroup, openBoxGroup, measureGroup, previewGroup);

    const raycaster = new THREE.Raycaster();
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Camera transition state
    let transitionActive = false;
    const transitionPos = new THREE.Vector3();
    const transitionTarget = new THREE.Vector3();
    let lastFrameTime = performance.now();

    // Render-on-demand scheduler with software-WebGL fence pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== "function") {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const delta = Math.min((now - lastFrameTime) / 1000, 0.1);
        lastFrameTime = now;

        let needsMoreFrames = false;

        if (transitionActive) {
          const lambda = 9;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, transitionPos.x, lambda, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, transitionPos.y, lambda, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, transitionPos.z, lambda, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, transitionTarget.x, lambda, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, transitionTarget.y, lambda, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, transitionTarget.z, lambda, delta);

          const posErr = camera.position.distanceTo(transitionPos);
          const tgtErr = controls.target.distanceTo(transitionTarget);
          const eps = Math.max(engine.modelMaxDim * 0.002, 0.002);
          if (posErr < eps && tgtErr < eps) {
            camera.position.copy(transitionPos);
            controls.target.copy(transitionTarget);
            transitionActive = false;
          } else {
            needsMoreFrames = true;
          }
        }

        const controlsUpdated = controls.update();
        if (controlsUpdated && controls.enableDamping) {
          needsMoreFrames = true;
        }

        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        syncProjectedLabels();

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsMoreFrames)) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const fitView = (preset: FitPreset, animate: boolean) => {
      const { position, target } = cameraPose({
        preset,
        center: engine.modelCenter,
        size: engine.modelSize,
        fovDeg: camera.fov,
        aspect: camera.aspect,
      });
      startCameraTransition(position, target);
      if (!animate) finishCameraTransition();
      engine.fitPreset = preset;
    };

    const startCameraTransition = (pos: THREE.Vector3, target: THREE.Vector3) => {
      engine.fitPreset = null;
      transitionPos.copy(pos);
      transitionTarget.copy(target);
      transitionActive = true;
      lastFrameTime = performance.now();
      if (document.hidden) finishCameraTransition();
      requestRender();
    };

    const finishCameraTransition = () => {
      if (!transitionActive) return;
      camera.position.copy(transitionPos);
      controls.target.copy(transitionTarget);
      transitionActive = false;
      controls.update();
      camera.updateMatrixWorld();
    };

    const cancelCameraTransition = () => {
      transitionActive = false;
    };

    // Selected mesh(es) highlight management (supports single & Shift+Click multi-select)
    let highlightedEntries: Array<{
      mesh: THREE.Mesh;
      originalMaterial: THREE.Material | THREE.Material[];
    }> = [];
    let clonedHighlightMats: THREE.Material[] = [];

    const clearSelectedHighlight = () => {
      for (const entry of highlightedEntries) {
        entry.mesh.material = entry.originalMaterial;
      }
      clonedHighlightMats.forEach((m) => m.dispose());
      clonedHighlightMats = [];
      highlightedEntries = [];

      while (selectedBoxGroup.children.length > 0) {
        const c = selectedBoxGroup.children[0];
        selectedBoxGroup.remove(c);
        disposeObjectTree(c);
      }
    };

    const applySelectedHighlights = (meshes: THREE.Mesh[]) => {
      clearSelectedHighlight();
      if (meshes.length === 0) {
        requestRender();
        return;
      }

      const seen = new Set<string>();
      const unionBox = new THREE.Box3();

      const tintMat = (mat: THREE.Material) => {
        const cloned = engine.look?.solidCopy(mat) ?? mat.clone();
        clonedHighlightMats.push(cloned);
        if ("emissive" in cloned && cloned.emissive instanceof THREE.Color) {
          cloned.emissive = new THREE.Color(0xd97706);
          (cloned as THREE.MeshStandardMaterial).emissiveIntensity = 0.25;
        }
        return cloned;
      };

      for (const mesh of meshes) {
        if (seen.has(mesh.uuid)) continue;
        seen.add(mesh.uuid);

        highlightedEntries.push({
          mesh,
          originalMaterial: mesh.material,
        });

        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(tintMat)
          : tintMat(mesh.material);

        const mBox = new THREE.Box3().setFromObject(mesh);
        if (!mBox.isEmpty()) {
          unionBox.union(mBox);
        }
      }

      if (!unionBox.isEmpty()) {
        const helper = new THREE.Box3Helper(unionBox, new THREE.Color(0xf59e0b));
        selectedBoxGroup.add(helper);
      }
      requestRender();
    };

    // Measurement 3D primitives builder
    const rebuildMeasurementObjects = (
      items: MeasurementItem[],
      pendingA: { x: number; y: number; z: number } | null
    ) => {
      while (measureGroup.children.length > 0) {
        const c = measureGroup.children[0];
        measureGroup.remove(c);
        disposeObjectTree(c);
      }

      const radius = Math.max(engine.modelMaxDim * 0.01, 0.012);
      const sphereGeo = new THREE.SphereGeometry(radius, 14, 14);
      const sphereMat = new THREE.MeshBasicMaterial({ color: 0xef4444, depthTest: false });
      const lineMat = new THREE.LineBasicMaterial({ color: 0xef4444, depthTest: false });

      if (pendingA) {
        const mA = new THREE.Mesh(sphereGeo.clone(), sphereMat.clone());
        mA.position.set(pendingA.x, pendingA.y, pendingA.z);
        mA.renderOrder = 20;
        measureGroup.add(mA);
      }

      for (const item of items) {
        const pA = new THREE.Vector3(item.pointA.x, item.pointA.y, item.pointA.z);
        const pB = new THREE.Vector3(item.pointB.x, item.pointB.y, item.pointB.z);

        const dotA = new THREE.Mesh(sphereGeo.clone(), sphereMat.clone());
        dotA.position.copy(pA);
        dotA.renderOrder = 20;

        const dotB = new THREE.Mesh(sphereGeo.clone(), sphereMat.clone());
        dotB.position.copy(pB);
        dotB.renderOrder = 20;

        const lineGeo = new THREE.BufferGeometry().setFromPoints([pA, pB]);
        const line = new THREE.Line(lineGeo, lineMat.clone());
        line.renderOrder = 19;

        measureGroup.add(dotA, dotB, line);
      }

      sphereGeo.dispose();
      sphereMat.dispose();
      lineMat.dispose();
      requestRender();
    };

    // Hover preview marker & rubber-band measurement line
    const updatePreviewMarker = (
      point: THREE.Vector3 | null,
      snapped: boolean,
      pendingA: { x: number; y: number; z: number } | null
    ) => {
      while (previewGroup.children.length > 0) {
        const c = previewGroup.children[0];
        previewGroup.remove(c);
        disposeObjectTree(c);
      }

      if (point) {
        const radius = Math.max(engine.modelMaxDim * (snapped ? 0.013 : 0.009), 0.01);
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 14, 14),
          new THREE.MeshBasicMaterial({
            color: snapped ? 0x10b981 : 0x2563eb,
            depthTest: false,
          })
        );
        dot.position.copy(point);
        dot.renderOrder = 25;
        previewGroup.add(dot);

        if (pendingA) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(pendingA.x, pendingA.y, pendingA.z),
            point.clone(),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: 0xf97316,
            depthTest: false,
          });
          const line = new THREE.Line(lineGeo, lineMat);
          line.renderOrder = 24;
          previewGroup.add(line);
        }
      }
      requestRender();
    };

    const engine: EngineRefs = {
      renderer,
      scene,
      camera,
      controls,
      pmremTexture,
      modelRoot,
      overallBoxGroup,
      selectedBoxGroup,
      openBoxGroup,
      measureGroup,
      previewGroup,
      edgeGroup,
      edges: null,
      look: null,
      displayMode: "edges",
      setDisplayMode: (mode) => {
        engine.displayMode = mode;
        const wantsEdges = mode !== "shaded";
        if (wantsEdges) engine.edges?.start();
        edgeGroup.visible = wantsEdges;
        engine.look?.apply(mode, (engine.edges?.count ?? 0) > 0);
        requestRender();
      },
      withPlainLook: (fn) => {
        const mode = engine.displayMode;
        engine.look?.apply("shaded", false);
        try {
          return fn();
        } finally {
          engine.look?.apply(mode, (engine.edges?.count ?? 0) > 0);
        }
      },
      setFov: (fov) => {
        const ratio = distanceRatio(camera.fov, fov);
        if (ratio !== 1) {
          finishCameraTransition();
          camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);
          camera.fov = fov;
        }
        const far = distanceRatio(FOV_PERSPECTIVE, fov) * engine.modelMaxDim;
        controls.minDistance = far * 0.02;
        controls.maxDistance = far * 12;
        camera.updateProjectionMatrix();
        requestRender();
      },
      gridHelper,
      contactShadowMesh,
      keyLight,
      hemiLight,
      rimLight,
      raycaster,
      isSoftwareGl,
      maxAnisotropy,
      modelMeshes: [],
      modelMaxDim: 3,
      modelCenter: new THREE.Vector3(0, 1.2, 0),
      modelSize: new THREE.Vector3(3, 2.4, 3),
      fitPreset: null,
      fitView,
      requestRender,
      startCameraTransition,
      cancelCameraTransition,
      finishCameraTransition,
      clearSelectedHighlight,
      applySelectedHighlights,
      rebuildMeasurementObjects,
      updatePreviewMarker,
    };

    engineRef.current = engine;

    // OrbitControls events
    const onControlsStart = () => {
      engine.fitPreset = null;
      cancelCameraTransition();
      // Rhino view-based behavior: orbiting away dismisses passive restored Markup overlay
      if (activePassiveMarkupIdRef.current) {
        setActivePassiveMarkupId(null);
      }
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener("start", onControlsStart);
    controls.addEventListener("change", onControlsChange);

    // Helper: compute raycast point with optional vertex snap & axis lock
    const computeMeasureHit = (clientX: number, clientY: number): { point: THREE.Vector3; snapped: boolean } | null => {
      if (engine.modelMeshes.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_pointerNdc, camera);
      const hits = raycaster.intersectObjects(engine.modelMeshes.filter((m) => m.visible), false);
      if (hits.length === 0) return null;

      const hit = hits[0];
      _vHit.copy(hit.point);
      let snapped = false;

      if (snapToVertexRef.current && hit.face && hit.object instanceof THREE.Mesh) {
        const posAttr = hit.object.geometry.attributes.position;
        if (posAttr) {
          const indices = [hit.face.a, hit.face.b, hit.face.c];
          const snapThreshold = Math.max(engine.modelMaxDim * 0.035, 0.03);
          let bestDist = snapThreshold;
          for (const idx of indices) {
            _vA.fromBufferAttribute(posAttr, idx).applyMatrix4(hit.object.matrixWorld);
            const dist = _vA.distanceTo(_vHit);
            if (dist < bestDist) {
              bestDist = dist;
              _vBest.copy(_vA);
              snapped = true;
            }
          }
          if (snapped) {
            _vHit.copy(_vBest);
          }
        }
      }

      // Apply axis lock relative to pendingPointA
      const pA = pendingPointARef.current;
      const lock = axisLockRef.current;
      if (pA && lock !== "none") {
        if (lock === "x") {
          _vHit.set(_vHit.x, pA.y, pA.z);
        } else if (lock === "y") {
          _vHit.set(pA.x, _vHit.y, pA.z);
        } else if (lock === "z") {
          _vHit.set(pA.x, pA.y, _vHit.z);
        }
      }

      return { point: _vHit.clone(), snapped };
    };

    // Pointer handling: distinguish click vs orbit drag vs marquee box-select
    let downX = 0;
    let downY = 0;
    let marqueeActive = false;
    let marqueeStartX = 0;
    let marqueeStartY = 0;
    let lastHoverTime = 0;

    const cancelMarqueeDrag = (pointerId?: number) => {
      if (!marqueeActive) return;
      marqueeActive = false;
      setMarqueeBox(null);
      if (pointerId !== undefined) {
        try {
          if (renderer.domElement.hasPointerCapture(pointerId)) {
            renderer.domElement.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore if capture was already released
        }
      }
    };

    /** Khối nằm dưới con trỏ: cả nhóm hoặc từng chi tiết, tuỳ cách chọn đang bật và nhóm đang mở */
    const pickAt = (clientX: number, clientY: number): { hit: string; node: GroupNode; uuids: string[]; open: string | null } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
      const hit = raycaster.intersectObjects(engine.modelMeshes.filter((m) => m.visible), false)[0]?.object.uuid;
      if (!hit) return null;
      const ix = treeIndexRef.current;
      const leaf = ix.leaf.get(hit) ?? { id: hit, mesh: hit };
      const at = selectByGroupRef.current ? ownerAt(ix, openGroupIdRef.current, hit) : null;
      const node = at?.node ?? leaf;
      return { hit, node, uuids: meshesOf(node), open: at ? at.open : openGroupIdRef.current };
    };
    const setOpen = (id: string | null) => {
      openGroupIdRef.current = id;
      setOpenGroupId(id);
    };
    const selectUuids = (uuids: string[]) => {
      selectedPartUuidsRef.current = uuids;
      setSelectedPartUuids(uuids);
      const set = new Set(uuids);
      applySelectedHighlights(engine.modelMeshes.filter((m) => set.has(m.uuid)));
    };

    // Chuột phải: kéo là dời hình, bấm rồi thả tại chỗ là mở menu của khối
    let rightX = 0;
    let rightY = 0;
    const onRightDown = (e: PointerEvent) => {
      if (e.button !== 2) return;
      rightX = e.clientX;
      rightY = e.clientY;
    };
    const onRightUp = (e: PointerEvent) => {
      if (e.button !== 2 || e.pointerType === "touch" || toolModeRef.current === "markup" || engine.modelMeshes.length === 0) return;
      if (Math.hypot(e.clientX - rightX, e.clientY - rightY) > 5) return;
      const at = pickAt(e.clientX, e.clientY);
      const now = new Set(selectedPartUuidsRef.current);
      if (!at) selectUuids([]);
      else if (!at.uuids.every((u) => now.has(u))) {
        setOpen(at.open);
        selectUuids(at.uuids);
      }
      const rect = renderer.domElement.getBoundingClientRect();
      setViewportMenu({ kind: "object", x: e.clientX - rect.left + 2, y: e.clientY - rect.top + 2 });
    };
    const onDoubleClick = (e: MouseEvent) => {
      if (toolModeRef.current !== "orbit" && toolModeRef.current !== "inspect") return;
      const at = pickAt(e.clientX, e.clientY);
      if (!at) return;
      // Bấm đúp vào nhóm là mở nhóm đó ra và chọn món bên trong, như SketchUp
      if (at.node.children) {
        setOpen(at.node.id);
        selectUuids(meshesOf(ownerAt(treeIndexRef.current, at.node.id, at.hit)!.node));
      }
      focusOnRef.current(at.uuids);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      downX = e.clientX;
      downY = e.clientY;

      if (toolModeRef.current === "marquee" && engine.modelMeshes.length > 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        marqueeActive = true;
        marqueeStartX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        marqueeStartY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unsupported
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (marqueeActive) {
        const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moveDist > 5) {
          const rect = renderer.domElement.getBoundingClientRect();
          const currentX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
          const currentY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
          setMarqueeBox({
            startX: marqueeStartX,
            startY: marqueeStartY,
            currentX,
            currentY,
            mode: currentX >= marqueeStartX ? "window" : "crossing",
          });
        }
        return;
      }

      if (toolModeRef.current !== "measure") return;
      const now = performance.now();
      if (now - lastHoverTime < 40) return; // ~25fps throttled raycast
      lastHoverTime = now;

      const hit = computeMeasureHit(e.clientX, e.clientY);
      if (hit) {
        setHoverSnapped(hit.snapped);
        updatePreviewMarker(hit.point, hit.snapped, pendingPointARef.current);
      } else {
        setHoverSnapped(false);
        updatePreviewMarker(null, false, pendingPointARef.current);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const mode = toolModeRef.current;

      // Finish marquee box-selection when user dragged a rectangle
      if (marqueeActive) {
        const rect = renderer.domElement.getBoundingClientRect();
        const endX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const endY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
        cancelMarqueeDrag(e.pointerId);

        if (moveDist > 5 && engine.modelMeshes.length > 0) {
          const minX = Math.min(marqueeStartX, endX);
          const maxX = Math.max(marqueeStartX, endX);
          const minY = Math.min(marqueeStartY, endY);
          const maxY = Math.max(marqueeStartY, endY);
          const marqueeMode: MarqueeSelectMode = endX >= marqueeStartX ? "window" : "crossing";

          const matchedMeshes = selectMeshesInMarquee({
            camera,
            meshes: engine.modelMeshes,
            raycaster,
            minX,
            maxX,
            minY,
            maxY,
            viewportWidth: rect.width,
            viewportHeight: rect.height,
            mode: marqueeMode,
          });
          let matchedUuids = matchedMeshes.map((m) => m.uuid);

          // In "Theo Group" mode, expand every matched mesh to its full Group
          if (selectByGroupRef.current && matchedUuids.length > 0) {
            const expanded = new Set<string>();
            const ix = treeIndexRef.current;
            // Đang mở một nhóm thì chỉ quét các món trong nhóm đó; quét ngoài nhóm thì coi như đã ra ngoài
            const openNode = openGroupIdRef.current ? ix.byId.get(openGroupIdRef.current) : undefined;
            const inside = new Set(openNode ? meshesOf(openNode) : []);
            const own = matchedUuids.filter((u) => inside.has(u));
            if (openNode && own.length === 0) setOpen(null);
            for (const u of own.length > 0 ? own : matchedUuids) {
              if (expanded.has(u)) continue;
              const owner = ownerAt(ix, openGroupIdRef.current, u);
              if (owner) meshesOf(owner.node).forEach((mu) => expanded.add(mu));
              else expanded.add(u);
            }
            matchedUuids = Array.from(expanded);
          }

          const prevUuids = selectedPartUuidsRef.current;
          let nextUuids: string[];

          if (e.altKey) {
            const removeSet = new Set(matchedUuids);
            nextUuids = prevUuids.filter((id) => !removeSet.has(id));
          } else if (e.shiftKey) {
            const merged = new Set(prevUuids);
            matchedUuids.forEach((id) => merged.add(id));
            nextUuids = Array.from(merged);
          } else {
            nextUuids = matchedUuids;
          }

          selectedPartUuidsRef.current = nextUuids;
          setSelectedPartUuids(nextUuids);
          const nextUuidSet = new Set(nextUuids);
          const nextMeshes = engine.modelMeshes.filter((m) => nextUuidSet.has(m.uuid));
          applySelectedHighlights(nextMeshes);
          return;
        }
      }

      if (moveDist > 5) return; // user was orbiting/panning

      if (engine.modelMeshes.length === 0) return;

      // Bấm vào khối là chọn, kể cả khi đang ở công cụ Xoay (kéo mới là xoay)
      if (mode === "inspect" || mode === "marquee" || mode === "orbit") {
        const target = pickAt(e.clientX, e.clientY);
        if (target) {
          const targetUuids = target.uuids;
          setOpen(target.open);
          const prevUuids = selectedPartUuidsRef.current;
          let nextUuids: string[];
          if (e.shiftKey) {
            const prevSet = new Set(prevUuids);
            const allAlreadySelected = targetUuids.every((id) => prevSet.has(id));
            if (allAlreadySelected) {
              const removeSet = new Set(targetUuids);
              nextUuids = prevUuids.filter((id) => !removeSet.has(id));
            } else {
              const merged = new Set(prevUuids);
              targetUuids.forEach((id) => merged.add(id));
              nextUuids = Array.from(merged);
            }
          } else {
            nextUuids = [...targetUuids];
          }

          selectedPartUuidsRef.current = nextUuids;
          setSelectedPartUuids(nextUuids);
          const nextUuidSet = new Set(nextUuids);
          const nextMeshes = engine.modelMeshes.filter((m) => nextUuidSet.has(m.uuid));
          applySelectedHighlights(nextMeshes);
        } else if (!e.shiftKey) {
          // Bấm ra khoảng trống khi không còn gì đang chọn thì ra khỏi nhóm đang mở một cấp
          if (selectedPartUuidsRef.current.length === 0 && openGroupIdRef.current) {
            setOpen(treeIndexRef.current.parent.get(openGroupIdRef.current) ?? null);
          }
          // Clicking empty space without Shift clears selection; holding Shift preserves current multi-selection
          selectedPartUuidsRef.current = [];
          setSelectedPartUuids([]);
          applySelectedHighlights([]);
        }
        return;
      }

      if (mode === "measure") {
        const hit = computeMeasureHit(e.clientX, e.clientY);
        if (!hit) return;

        const pA = pendingPointARef.current;
        if (!pA) {
          const nextA = { x: hit.point.x, y: hit.point.y, z: hit.point.z };
          setPendingPointA(nextA);
          rebuildMeasurementObjects(measurementsRef.current, nextA);
        } else {
          const pB = { x: hit.point.x, y: hit.point.y, z: hit.point.z };
          _vB.set(pA.x, pA.y, pA.z);
          _vC.set(pB.x, pB.y, pB.z);
          const rawDist = _vB.distanceTo(_vC);

          const newItem: MeasurementItem = {
            id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pointA: pA,
            pointB: pB,
            rawDistance: rawDist,
            rawDx: Math.abs(pB.x - pA.x),
            rawDy: Math.abs(pB.y - pA.y),
            rawDz: Math.abs(pB.z - pA.z),
          };
          const updated = [...measurementsRef.current, newItem];
          setMeasurements(updated);
          setPendingPointA(null);
          updatePreviewMarker(null, false, null);
          rebuildMeasurementObjects(updated, null);
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      cancelMarqueeDrag(e.pointerId);
    };

    renderer.domElement.addEventListener("pointerdown", onRightDown);
    renderer.domElement.addEventListener("pointerup", onRightUp);
    renderer.domElement.addEventListener("dblclick", onDoubleClick);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerCancel);

    // WebGL context loss safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    // ResizeObserver for crisp full-container viewport sizing
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h, false);
          // Khung đổi cỡ (mở bảng, xoay máy) mà người dùng chưa tự xoay hình: căn lại cho mô hình nằm trọn.
          // Đang ghi chú thì giữ nguyên góc, vì nét vẽ bám theo góc đó.
          if (engine.fitPreset && engine.modelMeshes.length > 0 && toolModeRef.current !== "markup") {
            fitView(engine.fitPreset, false);
          }
          requestRender();
        }
      }
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onControlsStart);
      controls.removeEventListener("change", onControlsChange);
      controls.dispose();

      renderer.domElement.removeEventListener("pointerdown", onRightDown);
      renderer.domElement.removeEventListener("pointerup", onRightUp);
      renderer.domElement.removeEventListener("dblclick", onDoubleClick);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerCancel);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);

      clearSelectedHighlight();
      detachProxyRef.current?.();
      detachProxyRef.current = null;
      engine.edges?.dispose();
      disposeObjectTree(modelRoot);
      disposeObjectTree(overallBoxGroup);
      disposeObjectTree(selectedBoxGroup);
      disposeObjectTree(openBoxGroup);
      disposeObjectTree(measureGroup);
      disposeObjectTree(previewGroup);
      disposeObjectTree(contactShadowMesh);
      engine.gridHelper.geometry.dispose();
      const gMat = engine.gridHelper.material;
      if (Array.isArray(gMat)) gMat.forEach((m) => m.dispose());
      else gMat.dispose();
      pmremTexture.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Restore session model automatically when reopening modal
  useEffect(() => {
    if (!isOpen || !engineRef.current) return;
    if (!session) return;

    if (session.kind === "demo") {
      const engine = engineRef.current;
      const demo = createDemoBoothModel(engine.isSoftwareGl, engine.maxAnisotropy);
      setSourceScale("m");
      mountLoadedObject(demo, session.name);
    } else if (session.kind === "files" && session.files && session.files.length > 0) {
      loadFiles(session.files);
    }
    // Only trigger on modal open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Sync display toggles with Three.js scene
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.overallBoxGroup.visible = showOverallBox;
    engine.requestRender();
  }, [showOverallBox]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.gridHelper.visible = showGrid;
    engine.requestRender();
  }, [showGrid]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.scene.background = new THREE.Color((darkStudio ? VIEWPORT.dark : VIEWPORT.light).bg);
    engine.contactShadowMesh.visible = !darkStudio;

    // Update grid colors cleanly
    const maxDim = engine.modelMaxDim;
    engine.scene.remove(engine.gridHelper);
    engine.gridHelper.geometry.dispose();
    const oldMat = engine.gridHelper.material;
    if (Array.isArray(oldMat)) oldMat.forEach((m) => m.dispose());
    else oldMat.dispose();

    const nextGrid = new THREE.GridHelper(
      Math.ceil(maxDim * 3.2),
      24,
      (darkStudio ? VIEWPORT.dark : VIEWPORT.light).axis,
      (darkStudio ? VIEWPORT.dark : VIEWPORT.light).grid
    );
    nextGrid.position.y = -0.001 * maxDim;
    nextGrid.visible = showGrid;
    engine.gridHelper = nextGrid;
    engine.scene.add(nextGrid);
    engine.requestRender();
  }, [darkStudio, showGrid]);

  // Sync OrbitControls mouse buttons, lock camera in Markup mode, and clear transient overlays
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (toolMode === "markup") {
      // Rhino Markup behavior: lock 3D camera while sketching directly over the viewport
      engine.controls.enabled = false;
      setMarqueeBox(null);
      setShowPartsDrawer(false);
      setShowMeasureList(false);
      setShowMarkupsDrawer(false);
      setShowCaptureMenu(false);
    } else {
      engine.controls.enabled = true;
      if (toolMode === "marquee") {
        // Left-drag draws selection rectangle; right-drag rotates and wheel zooms
        engine.controls.mouseButtons = {
          LEFT: null,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
      } else {
        setMarqueeBox(null);
        engine.controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      }
    }

    if (toolMode !== "measure") {
      setPendingPointA(null);
      setHoverSnapped(false);
      engine.updatePreviewMarker(null, false, null);
      engine.rebuildMeasurementObjects(measurementsRef.current, null);
    }
  }, [toolMode]);

  // Resize Three.js canvas cleanly whenever tab becomes active again
  useEffect(() => {
    if (!isOpen || !isActive || !engineRef.current || !canvasMountRef.current) return;
    const engine = engineRef.current;
    const container = canvasMountRef.current;
    const raf = window.requestAnimationFrame(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        engine.camera.aspect = w / h;
        engine.camera.updateProjectionMatrix();
        engine.renderer.setSize(w, h, false);
        engine.requestRender();
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, isActive]);

  // Đóng hộp gắn quy cách. Đang gõ dở thì hỏi lại, vì bấm lỡ ra ngoài là mất hết chữ đã gõ.
  const specInitialRef = useRef("");
  const [confirmDropSpec, setConfirmDropSpec] = useState(false);
  const [specError, setSpecError] = useState("");
  const specFingerprint = JSON.stringify([specDraft.material, specDraft.note, specDraft.quantity, specDraft.unit]);
  useEffect(() => {
    specInitialRef.current = specFingerprint;
    setConfirmDropSpec(false);
    setSpecError("");
    // Chỉ chụp lại lúc mở hộp cho khối khác, không phải mỗi lần gõ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specEditorTarget]);
  const requestCloseSpecEditor = useCallback(() => {
    const dirty =
      specFingerprint !== specInitialRef.current ||
      (specEditorTarget?.keys.length === 1 && specTargetNameDraft.trim() !== specEditorTarget.title.trim());
    if (dirty) setConfirmDropSpec((asking) => !asking);
    else setSpecEditorTarget(null);
  }, [specFingerprint, specEditorTarget, specTargetNameDraft]);

  // Phím tắt trong màn hình 3D (xem utils/viewer3dKeys.ts)
  useEffect(() => {
    if (!isOpen || !isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (bvktPreviewSession || cadRequest) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const action = viewer3dKey(e, {
        typing: tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT",
        dialogOpen: Boolean(specEditorTarget) || showOrthoModal,
        noteMode: toolModeRef.current === "markup",
      });
      if (!action) return;
      const hasModel = Boolean(engineRef.current?.modelMeshes.length);
      if (action === "help") {
        e.preventDefault();
        setShowShortcutsDialog(true);
      } else if (action === "open3d") {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if (action === "panel") {
        setDockCollapsed((prev) => !prev);
      } else if (action === "fit") {
        if (hasModel) engineRef.current?.fitView("fit", true);
      } else if (action === "isolate") {
        if (hasModel) toggleIsolateRef.current();
      } else if (action === "focus") {
        if (selectedPartUuidsRef.current.length > 0) focusOnRef.current(selectedPartUuidsRef.current);
        else if (hasModel) engineRef.current?.fitView("fit", true);
      } else if (action === "undo" || action === "redo") {
        if (!hasModel) return;
        e.preventDefault();
        (action === "undo" ? undoRef : redoRef).current();
      } else if (action === "group" || action === "ungroup") {
        e.preventDefault();
        if (hasModel) (action === "group" ? groupRef : ungroupRef).current();
      } else if (action === "inspect" || action === "marquee" || action === "measure") {
        if (hasModel) setToolMode(action);
      } else if (action === "note") {
        if (!hasModel) return;
        if (toolModeRef.current === "markup") {
          setToolMode("orbit");
          if (activeMarkupItems.length > 0) {
            showToast(`Đã tạm ẩn ghi chú (giữ nháp ${activeMarkupItems.length} nét — bấm M để vẽ tiếp)`);
          }
        } else {
          setActivePassiveMarkupId(null);
          if (activeMarkupItems.length === 0) {
            setEditingMarkupId(null);
            setEditingMarkupName(`Ghi chú ${String(savedMarkups.length + 1).padStart(2, "0")}`);
          }
          setToolMode("markup");
        }
      } else if (action === "escape") {
        if (toolModeRef.current === "markup") {
          setToolMode("orbit");
          if (activeMarkupItems.length > 0) {
            showToast(`Đã tạm ẩn ghi chú (giữ nháp ${activeMarkupItems.length} nét — bấm M để vẽ tiếp)`);
          }
        } else if (specEditorTarget) {
          requestCloseSpecEditor();
        } else if (showOrthoModal) {
          if (!exportingOrtho) setShowOrthoModal(false);
        } else if (showShortcutsHelp) {
          setShowShortcutsHelp(false);
        } else if (showSpecPinModeMenu) {
          setShowSpecPinModeMenu(false);
        } else if (showAiChat) {
          setShowAiChat(false);
        } else if (pendingPointARef.current) {
          setPendingPointA(null);
          engineRef.current?.updatePreviewMarker(null, false, null);
          engineRef.current?.rebuildMeasurementObjects(measurementsRef.current, null);
        } else if (showCaptureMenu) {
          setShowCaptureMenu(false);
        } else if (showMarkupsDrawer) {
          setShowMarkupsDrawer(false);
        } else if (showPartsDrawer) {
          setShowPartsDrawer(false);
        } else if (showMeasureList) {
          setShowMeasureList(false);
        } else if (activePassiveMarkupIdRef.current) {
          setActivePassiveMarkupId(null);
        } else if (selectedPartUuidsRef.current.length > 0) {
          selectedPartUuidsRef.current = [];
          setSelectedPartUuids([]);
          engineRef.current?.applySelectedHighlights([]);
        } else if (openGroupIdRef.current) {
          setOpenGroupId(treeIndexRef.current.parent.get(openGroupIdRef.current) ?? null);
        } else if (toolModeRef.current !== "orbit") {
          setToolMode("orbit");
        }
        // Hết việc để thoát thì đứng yên: Esc không được đẩy người dùng ra khỏi mô hình đang làm.
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isOpen,
    isActive,
    bvktPreviewSession,
    cadRequest,
    specEditorTarget,
    showOrthoModal,
    showCaptureMenu,
    showMarkupsDrawer,
    showPartsDrawer,
    showMeasureList,
    showShortcutsHelp,
    showSpecPinModeMenu,
    showAiChat,
    activeMarkupItems.length,
    savedMarkups.length,
    showToast,
    exportingOrtho,
    requestCloseSpecEditor,
  ]);

  // Bấm ra ngoài thì đóng menu chụp ảnh và khung hướng dẫn
  const captureMenuRef = useRef<HTMLDivElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showCaptureMenu && !showShortcutsHelp) return;
    const onDown = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!captureMenuRef.current?.contains(at)) setShowCaptureMenu(false);
      if (!helpRef.current?.contains(at)) setShowShortcutsHelp(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [showCaptureMenu, showShortcutsHelp]);

  const specDialogRef = useRef<HTMLDivElement>(null);
  const orthoDialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(specDialogRef, Boolean(specEditorTarget));
  useDialogFocus(orthoDialogRef, showOrthoModal);

  // Chọn khối trên mô hình thì danh sách tự cuộn tới dòng của khối đó
  const outlinerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedPartUuids.length === 0 || rightInspectorTab !== "outliner") return;
    // Chờ một nhịp để các nhóm chứa khối đó mở ra xong
    const wait = window.setTimeout(() => outlinerRef.current?.querySelector('[data-picked="true"]')?.scrollIntoView({ block: "nearest" }), 60);
    return () => window.clearTimeout(wait);
  }, [selectedPartUuids, rightInspectorTab, partsDrawerTab]);

  // Khối đang chọn nằm trong nhóm thì mở sẵn các nhóm chứa nó trong danh sách
  useEffect(() => {
    const need = selectedNodes.length === 1 ? pathOf(treeIndex, selectedNodes[0].id).map((n) => n.id) : [];
    if (need.length > 0) setExpandedIds((prev) => (need.every((id) => prev.has(id)) ? prev : new Set([...prev, ...need])));
  }, [selectedNodes, treeIndex]);

  // Khung bao quanh nhóm đang mở, để biết bấm vào đâu là còn ở trong nhóm
  useEffect(() => {
    const engine = engineRef.current;
    const node = openGroupId ? treeIndex.byId.get(openGroupId) : undefined;
    if (!engine || !node) return;
    const { rawCenter: c, rawSize: size } = readNode(node);
    const pad = engine.modelMaxDim * 0.004;
    const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(c.x, c.y, c.z), new THREE.Vector3(size.x + pad, size.y + pad, size.z + pad));
    const helper = new THREE.Box3Helper(box, new THREE.Color(0x0a6fc2));
    helper.raycast = () => undefined;
    engine.openBoxGroup.add(helper);
    engine.requestRender();
    return () => {
      engine.openBoxGroup.remove(helper);
      disposeObjectTree(helper);
      engine.requestRender();
    };
  }, [openGroupId, treeIndex, readNode]);

  // Smoothly focus camera on one or multiple selected meshes
  const focusCameraOnPartUuids = useCallback((uuids: string[], close = false) => {
    const engine = engineRef.current;
    if (!engine || uuids.length === 0) return;
    const meshes = engine.modelMeshes.filter((m) => uuids.includes(m.uuid));
    if (meshes.length === 0) return;

    const unionBox = new THREE.Box3();
    for (const mesh of meshes) {
      unionBox.expandByObject(mesh);
    }
    if (unionBox.isEmpty()) return;

    const center = unionBox.getCenter(new THREE.Vector3());
    const size = unionBox.getSize(new THREE.Vector3());
    // Khối rất nhỏ thì vẫn chừa phần xung quanh để biết nó nằm ở đâu
    const least = close ? 0 : engine.modelMaxDim * 0.12;
    const { position } = cameraPose({
      preset: "iso",
      center,
      size: size.clampScalar(least, Infinity),
      fovDeg: engine.camera.fov,
      aspect: engine.camera.aspect,
    });
    engine.startCameraTransition(position, center);
  }, []);
  focusOnRef.current = focusCameraOnPartUuids;

  // Select a Group from the Parts/Groups drawer (hold Shift to add/remove whole Groups)
  const handleSelectGroupFromList = useCallback(
    (group: ModelGroupInfo, focusCamera = false, additive = false) => {
      const engine = engineRef.current;
      if (!engine || group.meshUuids.length === 0) return;

      const prevUuids = selectedPartUuidsRef.current;
      let nextUuids: string[];
      if (additive) {
        const prevSet = new Set(prevUuids);
        const allSel = group.meshUuids.every((id) => prevSet.has(id));
        if (allSel) {
          const rm = new Set(group.meshUuids);
          nextUuids = prevUuids.filter((id) => !rm.has(id));
        } else {
          const merged = new Set(prevUuids);
          group.meshUuids.forEach((id) => merged.add(id));
          nextUuids = Array.from(merged);
        }
      } else {
        nextUuids = [...group.meshUuids];
      }

      selectedPartUuidsRef.current = nextUuids;
      setSelectedPartUuids(nextUuids);
      setToolMode("inspect");

      const nextUuidSet = new Set(nextUuids);
      const nextMeshes = engine.modelMeshes.filter((m) => nextUuidSet.has(m.uuid));
      engine.applySelectedHighlights(nextMeshes);

      if (focusCamera && nextUuids.length > 0) {
        focusCameraOnPartUuids(additive ? nextUuids : group.meshUuids);
      }
    },
    [focusCameraOnPartUuids]
  );

  const remember = useCallback((entry: Past) => {
    pastRef.current = [...pastRef.current.slice(1 - HISTORY), entry];
    futureRef.current = [];
  }, []);

  /** Đặt cây nhóm, tên và quy cách theo `edit`; trả về bản ngược lại để hoàn tác */
  const applyTreeEdit = useCallback(
    (edit: TreeEdit): TreeEdit => {
      const nameOf = new Map(partsRef.current.map((p) => [p.uuid, p.name]));
      const back: TreeEdit = {
        label: edit.label,
        tree: treeIndexRef.current.tree,
        open: openGroupIdRef.current,
        names: Object.fromEntries(Object.keys(edit.names).map((u) => [u, nameOf.get(u) ?? ""])),
        specs: Object.fromEntries(Object.keys(edit.specs).map((k) => [k, specMapRef.current[k]])),
      };
      if (Object.keys(edit.names).length > 0) {
        partsRef.current = partsRef.current.map((p) => (p.uuid in edit.names ? { ...p, name: edit.names[p.uuid] } : p));
        setParts(partsRef.current);
      }
      if (Object.keys(edit.specs).length > 0) {
        const next = { ...specMapRef.current };
        for (const [k, tag] of Object.entries(edit.specs)) {
          if (tag) next[k] = tag;
          else delete next[k];
        }
        specMapRef.current = next;
        setSpecMap(next);
      }
      // Cập nhật ngay cả bản đang giữ trong ref: Trợ lý AI và cổng MCP chạy nhiều lệnh liền nhau
      const ix = indexTree(edit.tree);
      const read = nodeInfoReader(new Map(partsRef.current.map((p) => [p.uuid, p])));
      treeIndexRef.current = ix;
      allGroupsRef.current = edit.tree.map(read);
      everyGroupRef.current = [...ix.byId.values()].filter((n) => n.children || ix.parent.get(n.id) === null).map(read);
      openGroupIdRef.current = edit.open && ix.byId.has(edit.open) ? edit.open : null;
      setGroupTree(edit.tree);
      setOpenGroupId(openGroupIdRef.current);
      setOrthoSelectedGroupIds((prev) => (prev.every((id) => ix.byId.has(id)) ? prev : prev.filter((id) => ix.byId.has(id))));
      setRenamingTarget((curr) => (curr?.kind === "group" && !ix.byId.has(curr.id) ? null : curr));
      return back;
    },
    []
  );

  /** Một lệnh trên cây nhóm: ghi vào lịch sử, và mở đúng nhóm đang chứa các khối vừa làm */
  const commitTree = useCallback(
    (label: string, tree: GroupNode[], change: Partial<Pick<TreeEdit, "names" | "specs">> & { at?: string[] } = {}) => {
      const ix = indexTree(tree);
      const first = change.at ? coverNodes(ix, change.at)[0] : undefined;
      const open = first ? (ix.parent.get(first.id) ?? null) : openGroupIdRef.current;
      remember({ edit: applyTreeEdit({ label, tree, open, names: change.names ?? {}, specs: change.specs ?? {} }) });
    },
    [applyTreeEdit, remember]
  );

  const makeGroup = useCallback(
    (uuids: string[], wantedName = ""): ModelGroupInfo | null => {
      const ix = treeIndexRef.current;
      const id = `nhom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const tree = groupNodes(ix, uuids, id, wantedName.trim() || nextGroupName(ix));
      if (!tree) return null;
      commitTree("gộp nhóm", tree, { at: uuids });
      return everyGroupRef.current.find((g) => g.id === id) ?? null;
    },
    [commitTree]
  );

  const handleGroupSelection = useCallback(
    (rename = false) => {
      const info = makeGroup(selectedPartUuidsRef.current);
      if (!info) {
        showToast("Chọn từ 2 khối trở lên rồi mới gộp nhóm. Giữ Shift để chọn thêm");
        return;
      }
      showToast(`Đã gộp thành "${info.name}" (${info.meshCount} chi tiết)`);
      if (rename) {
        setRenamingTarget({ kind: "group", id: info.id, source: "bar" });
        setRenameDraft(info.name);
      }
    },
    [makeGroup, showToast]
  );

  /** Tách các nhóm này một cấp, hoặc tới từng chi tiết khi `deep`. Quy cách gắn cho cả nhóm mất theo nhóm. */
  const handleUngroupGroups = useCallback(
    (groupIds: string[], deep = false): { ungroupedCount: number; createdSubGroupsCount: number; names: string[] } => {
      const ix = treeIndexRef.current;
      const nodes = groupIds.map((id) => ix.byId.get(id)).filter((n): n is GroupNode => Boolean(n?.children));
      if (nodes.length === 0) {
        showToast("Khối này chỉ có 1 chi tiết, không tách nhỏ hơn được");
        return { ungroupedCount: 0, createdSubGroupsCount: 0, names: [] };
      }
      const tree = ungroupNodes(ix.tree, new Set(nodes.map((n) => n.id)), deep);
      const left = indexTree(tree).byId;
      const lost = Object.keys(specMapRef.current).filter((k) => k.startsWith("group:") && ix.byId.has(k.slice(6)) && !left.has(k.slice(6)));
      const made = nodes.reduce((sum, n) => sum + (deep ? meshesOf(n).length : n.children!.length), 0);
      commitTree("tách nhóm", tree, { at: nodes.flatMap(meshesOf), specs: Object.fromEntries(lost.map((k) => [k, undefined])) });
      showToast(
        `Đã tách ${nodes.length === 1 ? `"${nodes[0].name}"` : `${nodes.length} nhóm`} thành ${made} khối${
          lost.length > 0 ? ". Quy cách gắn cho cả nhóm đã gỡ, Ctrl+Z để lấy lại" : ""
        }`
      );
      return { ungroupedCount: nodes.length, createdSubGroupsCount: made, names: nodes.map((n) => n.name ?? "") };
    },
    [commitTree, showToast]
  );

  const handleMoveOut = useCallback(() => {
    const uuids = selectedPartUuidsRef.current;
    const tree = moveOut(treeIndexRef.current, uuids);
    if (!tree) return;
    commitTree("đưa ra khỏi nhóm", tree, { at: uuids });
    showToast("Đã đưa ra khỏi nhóm");
  }, [commitTree, showToast]);

  const handleMoveInto = useCallback(
    (targetId: string) => {
      const uuids = selectedPartUuidsRef.current;
      const tree = moveInto(treeIndexRef.current, uuids, targetId);
      if (!tree) return;
      commitTree("thêm vào nhóm", tree, { at: uuids });
      setExpandedIds((prev) => new Set([...prev, targetId]));
      showToast(`Đã thêm vào nhóm "${treeIndexRef.current.byId.get(targetId)?.name}"`);
    },
    [commitTree, showToast]
  );

  /** Đổi tên nhóm (theo id) hoặc chi tiết (theo uuid của mesh). Trả về số khối đã đổi. */
  const renameTargets = useCallback(
    (wanted: Map<string, string>): number => {
      const ix = treeIndexRef.current;
      const groups = new Map<string, string>();
      const names: Record<string, string> = {};
      const partName = new Map(partsRef.current.map((p) => [p.uuid, p.name]));
      for (const [id, name] of wanted) {
        const node = ix.byId.get(id) ?? ix.leaf.get(id);
        if (!node) continue;
        if (node.mesh) {
          if (partName.get(node.mesh) !== name) names[node.mesh] = name;
        } else if (node.name !== name) groups.set(node.id, name);
      }
      const count = groups.size + Object.keys(names).length;
      if (count > 0) commitTree("đổi tên", renameNodes(ix.tree, groups), { names });
      return count;
    },
    [commitTree]
  );

  /** Mở một nhóm để chọn món bên trong */
  const enterGroup = useCallback(
    (id: string | null) => {
      setOpenGroupId(id);
      setSelectByGroup(true);
      if (!id) return;
      setExpandedIds((prev) => new Set([...prev, id, ...pathOf(treeIndexRef.current, id).map((n) => n.id)]));
      selectedPartUuidsRef.current = [];
      setSelectedPartUuids([]);
      engineRef.current?.applySelectedHighlights([]);
    },
    []
  );

  useEffect(() => {
    syncProjectedLabels();
  }, [
    specMap,
    specPinMode,
    selectedPartUuids,
    hiddenPartUuids,
    everyGroup,
    parts,
    syncProjectedLabels,
  ]);

  const getGroupSpec = useCallback((g: ModelGroupInfo): ProductionSpecTag | undefined => specMap[specKeyOf(g)], [specMap]);

  const getPartSpec = useCallback(
    (partUuid: string): ProductionSpecTag | undefined => specMap[`part:${partUuid}`],
    [specMap]
  );

  const taggedSpecCount = useMemo(() => Object.values(specMap).filter((tag) => formatSpecSummary(tag)).length, [specMap]);

  useEffect(() => {
    onTaggedCountChange?.(taggedSpecCount);
  }, [onTaggedCountChange, taggedSpecCount]);

  const taggedUuidSet = useMemo(() => taggedMeshUuids(parts, everyGroup, specMap), [parts, everyGroup, specMap]);
  const taggedGroupIds = useMemo(
    () => allGroups.filter((g) => g.meshUuids.length > 0 && g.meshUuids.every((u) => taggedUuidSet.has(u))).map((g) => g.id),
    [allGroups, taggedUuidSet]
  );
  /** Khối nên tự tick khi xuất. Chỉ gắn cho chi tiết lẻ bên trong nhóm thì để danh sách "Từng chi tiết" lo */
  const exportGroupIds = useMemo(() => {
    const inner = parts.filter((p) => formatSpecSummary(specMap[`part:${p.uuid}`])).map((p) => treeIndex.leaf.get(p.uuid));
    const nested = inner.filter((n): n is GroupNode => Boolean(n && treeIndex.parent.get(n.id))).map(readNode);
    const picked = exportGroupPick([...everyGroup, ...nested], specMap);
    return picked.some((id) => !nested.some((n) => n.id === id)) ? picked : [];
  }, [everyGroup, parts, readNode, specMap, treeIndex]);
  const taggedPartUuids = useMemo(
    () => parts.filter((p) => formatSpecSummary(specMap[`part:${p.uuid}`])).map((p) => p.uuid),
    [parts, specMap]
  );
  /** Quy cách in lên bản vẽ: của chính khối đó; khối chưa gắn thì lấy quy cách của các món bên trong */
  const specTextOf = useCallback((g: ModelGroupInfo): string => innerSpecText(treeIndex.byId.get(g.id), specMap), [treeIndex, specMap]);
  const taggedGroupIdSet = useMemo(() => new Set(taggedGroupIds), [taggedGroupIds]);
  const hiddenUuidSet = useMemo(() => new Set(hiddenPartUuids), [hiddenPartUuids]);

  const openSpecEditorForGroup = useCallback(
    (grp: ModelGroupInfo) => {
      const key = specKeyOf(grp);
      const existing = specMap[key];
      const guessedCat =
        existing?.category
          ? existing.category
          : guessSpecCategoryFromName(grp.name);
      setShowMeasureList(false);
      setShowCaptureMenu(false);
      setSpecPresetSearch("");
      setActivePresetId(null);
      setSpecCategoryFilter(guessedCat);
      setSpecEditorTarget({
        keys: [key],
        title: grp.name,
        sizeText: formatWxHxD(grp.rawSize, sourceScale, displayUnit),
        heightMm: convertSceneValue(grp.rawSize.y, sourceScale, "mm"),
      });
      setSpecDraft(
        existing
          ? {
              ...existing,
              material: [existing.material, existing.finish].map((s) => s.trim()).filter(Boolean).join(" · "),
              finish: "",
              category: existing.category || guessedCat,
            }
          : { ...EMPTY_SPEC_DRAFT, category: guessedCat }
      );
    },
    [specMap, sourceScale, displayUnit]
  );

  const openSpecEditorForPart = useCallback(
    (part: PartInfo) => {
      const key = `part:${part.uuid}`;
      const existing = specMap[key];
      const guessedCat =
        existing?.category
          ? existing.category
          : guessSpecCategoryFromName(part.name);
      setShowMeasureList(false);
      setShowCaptureMenu(false);
      setSpecPresetSearch("");
      setActivePresetId(null);
      setSpecCategoryFilter(guessedCat);
      setSpecEditorTarget({
        keys: [key],
        title: part.name,
        sizeText: formatWxHxD(part.rawSize, sourceScale, displayUnit),
        heightMm: convertSceneValue(part.rawSize.y, sourceScale, "mm"),
      });
      setSpecDraft(
        existing
          ? {
              ...existing,
              material: [existing.material, existing.finish].map((s) => s.trim()).filter(Boolean).join(" · "),
              finish: "",
              category: existing.category || guessedCat,
            }
          : { ...EMPTY_SPEC_DRAFT, category: guessedCat }
      );
    },
    [specMap, sourceScale, displayUnit]
  );

  const openSpecEditorForSelection = useCallback(() => {
    if (!selectedCombinedInfo || selectedParts.length === 0) return;
    setShowMeasureList(false);
    setShowCaptureMenu(false);
    setSpecPresetSearch("");
    setActivePresetId(null);

    const heightMm = convertSceneValue(selectedCombinedInfo.rawSize.y, sourceScale, "mm");

    if (selectionMatchesExactGroups && selectedCompleteGroups.length > 0) {
      const keys = selectedCompleteGroups.map(specKeyOf);
      const firstExisting = specMap[keys[0]];
      const title =
        selectedCompleteGroups.length === 1
          ? selectedCompleteGroups[0].name
          : `${selectedCompleteGroups.length} nhóm đang chọn`;
      const guessedCat =
        firstExisting?.category
          ? firstExisting.category
          : guessSpecCategoryFromName(title);
      setSpecCategoryFilter(guessedCat);
      setSpecEditorTarget({
        keys,
        title,
        sizeText: formatWxHxD(selectedCombinedInfo.rawSize, sourceScale, displayUnit),
        heightMm,
      });
      setSpecDraft(
        firstExisting
          ? {
              ...firstExisting,
              material: [firstExisting.material, firstExisting.finish].map((s) => s.trim()).filter(Boolean).join(" · "),
              finish: "",
              category: firstExisting.category || guessedCat,
            }
          : { ...EMPTY_SPEC_DRAFT, category: guessedCat }
      );
    } else {
      const keys = selectedParts.map((p) => `part:${p.uuid}`);
      const firstExisting = specMap[keys[0]];
      const title =
        selectedParts.length === 1
          ? selectedParts[0].name
          : `${selectedParts.length} chi tiết lẻ đang chọn`;
      const guessedCat =
        firstExisting?.category
          ? firstExisting.category
          : guessSpecCategoryFromName(title);
      setSpecCategoryFilter(guessedCat);
      setSpecEditorTarget({
        keys,
        title,
        sizeText: formatWxHxD(selectedCombinedInfo.rawSize, sourceScale, displayUnit),
        heightMm,
      });
      setSpecDraft(
        firstExisting
          ? {
              ...firstExisting,
              material: [firstExisting.material, firstExisting.finish].map((s) => s.trim()).filter(Boolean).join(" · "),
              finish: "",
              category: firstExisting.category || guessedCat,
            }
          : { ...EMPTY_SPEC_DRAFT, category: guessedCat }
      );
    }
  }, [
    selectedCombinedInfo,
    selectedParts,
    selectionMatchesExactGroups,
    selectedCompleteGroups,
    specMap,
    sourceScale,
    displayUnit,
  ]);

  useEffect(() => {
    setSpecTargetNameDraft(specEditorTarget?.title || "");
  }, [specEditorTarget]);

  const handleApplySpecPreset = useCallback((preset: ProductionSpecPreset) => {
    setActivePresetId(preset.id);
    setSpecError("");
    const unifiedSpec = [preset.tag.material, preset.tag.finish]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" · ");
    setSpecDraft((prev) => ({
      ...preset.tag,
      material: unifiedSpec || preset.summary,
      finish: "",
      spec: "",
      quantity: prev.quantity > 1 ? prev.quantity : preset.tag.quantity,
    }));
  }, []);

  // Mẫu tự tạo trong mục "Khác"
  const [customSpecs, setCustomSpecs] = useState<ProductionSpecPreset[]>(() => loadCustomSpecs(window.localStorage));
  const specTextRef = useRef<HTMLTextAreaElement>(null);
  const allSpecPresets = useMemo(() => [...PRODUCTION_SPEC_PRESETS, ...customSpecs], [customSpecs]);
  const draftText = specDraft.material.trim();
  const draftAlreadyPreset = allSpecPresets.some((p) => p.summary.toLowerCase() === draftText.toLowerCase());

  const handlePickSpecCategory = useCallback((id: ProductionSpecCategoryId) => {
    setSpecCategoryFilter(id);
    // Vào "Khác" là tự gõ, nên quy cách này thuộc mục Khác; bấm sang mục khác chỉ để xem mẫu thì không đổi gì
    if (id !== "custom") return;
    setSpecDraft((prev) => ({ ...prev, category: "custom" }));
    if (!window.matchMedia(COMPACT_SCREEN).matches) specTextRef.current?.focus();
  }, []);

  const handleSaveCustomSpec = useCallback(() => {
    if (!addCustomSpec(window.localStorage, draftText, specDraft.unit)) {
      showToast("Trình duyệt không cho lưu mẫu. Bạn vẫn lưu được quy cách cho khối này.");
      return;
    }
    const list = loadCustomSpecs(window.localStorage);
    setCustomSpecs(list);
    setActivePresetId(list[0]?.id ?? null);
  }, [draftText, specDraft.unit, showToast]);

  const handleRemoveCustomSpec = useCallback((id: string) => {
    removeCustomSpec(window.localStorage, id);
    setCustomSpecs(loadCustomSpecs(window.localStorage));
  }, []);

  const filteredSpecPresets = useMemo(() => {
    const q = specPresetSearch.trim().toLowerCase();
    if (!q) {
      return allSpecPresets.filter((p) => p.category === specCategoryFilter);
    }
    return allSpecPresets.filter((p) => {
      const catTitle =
        PRODUCTION_SPEC_CATEGORIES.find((c) => c.id === p.category)?.title || "";
      return (
        p.title.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.tag.material.toLowerCase().includes(q) ||
        p.tag.finish.toLowerCase().includes(q) ||
        p.tag.spec.toLowerCase().includes(q) ||
        catTitle.toLowerCase().includes(q)
      );
    });
  }, [allSpecPresets, specCategoryFilter, specPresetSearch]);

  const handleSaveSpecEditor = useCallback(() => {
    if (!specEditorTarget) return;
    const cleaned: ProductionSpecTag = {
      category: specDraft.category || "custom",
      material: specDraft.material.trim(),
      finish: "",
      spec: "",
      quantity: Math.max(1, Number(specDraft.quantity) || 1),
      unit: specDraft.unit.trim() || "cái",
      note: specDraft.note.trim(),
    };
    if (!formatSpecSummary(cleaned)) {
      setSpecError("Chưa có mô tả. Chọn một mẫu hoặc gõ quy cách vào ô này.");
      specTextRef.current?.focus();
      return;
    }
    setSpecMap((prev) => {
      const next = { ...prev };
      for (const key of specEditorTarget.keys) {
        next[key] = cleaned;
      }
      return next;
    });
    let savedTitle = specEditorTarget.title;
    if (specEditorTarget.keys.length === 1) {
      const trimmedName = specTargetNameDraft.trim();
      const singleKey = specEditorTarget.keys[0];
      if (trimmedName && trimmedName !== specEditorTarget.title) {
        savedTitle = trimmedName;
        renameTargets(new Map([[singleKey.slice(singleKey.indexOf(":") + 1), trimmedName]]));
      }
    }
    setShowSpecPins(true);
    setSpecEditorTarget(null);
    showToast(
      specEditorTarget.keys.length > 1
        ? `Đã gắn quy cách cho ${specEditorTarget.keys.length} khối`
        : `Đã gắn quy cách cho "${savedTitle}"`
    );
  }, [specEditorTarget, specDraft, specTargetNameDraft, renameTargets, showToast]);

  const handleDeleteSpecEditor = useCallback(() => {
    if (!specEditorTarget) return;
    setSpecMap((prev) => {
      const next = { ...prev };
      for (const key of specEditorTarget.keys) {
        delete next[key];
      }
      return next;
    });
    setSpecEditorTarget(null);
    showToast("Đã gỡ quy cách sản xuất khỏi khối đã chọn");
  }, [specEditorTarget, showToast]);

  const handleSyncAllSpecsToBom = useCallback(() => {
    if (!onSyncSpecsToManual) return;
    const payload: Array<{ name: string; sizeText: string; spec: ProductionSpecTag }> = [];

    for (const grp of everyGroup) {
      // Khối chỉ có một chi tiết thì đã nằm trong danh sách chi tiết bên dưới
      const tag = treeIndex.byId.get(grp.id)?.mesh ? undefined : specMap[specKeyOf(grp)];
      if (tag && formatSpecSummary(tag)) {
        payload.push({
          name: grp.name,
          sizeText: formatWxHxD(grp.rawSize, sourceScale, displayUnit, true),
          spec: tag,
        });
      }
    }
    for (const part of parts) {
      const tag = specMap[`part:${part.uuid}`];
      if (tag && formatSpecSummary(tag)) {
        payload.push({
          name: part.name,
          sizeText: formatWxHxD(part.rawSize, sourceScale, displayUnit, true),
          spec: tag,
        });
      }
    }

    if (payload.length === 0) {
      showToast("Chưa có khối nào được gắn quy cách sản xuất để đồng bộ");
      return;
    }

    onSyncSpecsToManual(payload);
    showToast(`Đã đẩy ${payload.length} hạng mục quy cách từ 3D sang bảng BOM Hồ sơ sản xuất`);
  }, [onSyncSpecsToManual, everyGroup, treeIndex, parts, specMap, sourceScale, displayUnit, showToast]);

  // Inline rename handlers for both Groups and leaf Meshes
  const startRename = useCallback(
    (
      kind: "group" | "part",
      id: string,
      currentName: string,
      source: "bar" | "drawer" | "ortho"
    ) => {
      setRenamingTarget({ kind, id, source });
      setRenameDraft(currentName);
    },
    []
  );

  const cancelRename = useCallback(() => {
    setRenamingTarget(null);
    setRenameDraft("");
  }, []);

  const commitRename = useCallback(() => {
    if (!renamingTarget) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingTarget(null);
      setRenameDraft("");
      return;
    }

    if (renameTargets(new Map([[renamingTarget.id, trimmed]])) > 0) showToast(`Đã đổi tên thành "${trimmed}"`);

    setRenamingTarget(null);
    setRenameDraft("");
  }, [renamingTarget, renameDraft, renameTargets, showToast]);

  // Close bar-level rename if user selects a different object in the 3D scene
  useEffect(() => {
    setRenamingTarget((curr) => (curr && curr.source === "bar" ? null : curr));
  }, [selectedPartUuids]);

  // Select a part from the Parts List drawer (hold Shift to add/remove in multi-select)
  const handleSelectPartFromList = useCallback(
    (part: PartInfo, focusCamera = false, additive = false) => {
      const engine = engineRef.current;
      if (!engine) return;

      const prevUuids = selectedPartUuidsRef.current;
      const nextUuids = additive
        ? prevUuids.includes(part.uuid)
          ? prevUuids.filter((id) => id !== part.uuid)
          : [...prevUuids, part.uuid]
        : [part.uuid];

      selectedPartUuidsRef.current = nextUuids;
      setSelectedPartUuids(nextUuids);
      setToolMode("inspect");

      const nextMeshes = engine.modelMeshes.filter((m) => nextUuids.includes(m.uuid));
      engine.applySelectedHighlights(nextMeshes);

      if (focusCamera && nextUuids.length > 0) {
        focusCameraOnPartUuids(additive ? nextUuids : [part.uuid]);
      }
    },
    [focusCameraOnPartUuids]
  );

  // Delete single or all measurements
  const handleDeleteMeasurement = useCallback((id: string) => {
    const next = measurementsRef.current.filter((m) => m.id !== id);
    setMeasurements(next);
    engineRef.current?.rebuildMeasurementObjects(next, pendingPointARef.current);
  }, []);

  const handleClearAllMeasurements = useCallback(() => {
    setMeasurements([]);
    setPendingPointA(null);
    setProjectedLabels([]);
    engineRef.current?.updatePreviewMarker(null, false, null);
    engineRef.current?.rebuildMeasurementObjects([], null);
  }, []);

  // Capture crisp PNG screenshot right after synchronous render
  const captureScreenshot = useCallback(
    (action: "download" | "addToRender", cleanCapture = false) => {
      const engine = engineRef.current;
      if (!engine) return;

      const prevGrid = engine.gridHelper.visible;
      const prevOverall = engine.overallBoxGroup.visible;
      const prevSelected = engine.selectedBoxGroup.visible;
      const prevOpen = engine.openBoxGroup.visible;
      const prevPreview = engine.previewGroup.visible;

      if (cleanCapture) {
        engine.gridHelper.visible = false;
        engine.overallBoxGroup.visible = false;
        engine.selectedBoxGroup.visible = false;
        engine.openBoxGroup.visible = false;
        engine.previewGroup.visible = false;
      }

      let dataUrl = "";
      try {
        dataUrl = withHighResViewportExport(engine.renderer, engine.isSoftwareGl, () => {
          engine.renderer.render(engine.scene, engine.camera);
          return engine.renderer.domElement.toDataURL("image/png");
        });
      } finally {
        if (cleanCapture) {
          engine.gridHelper.visible = prevGrid;
          engine.overallBoxGroup.visible = prevOverall;
          engine.selectedBoxGroup.visible = prevSelected;
          engine.openBoxGroup.visible = prevOpen;
          engine.previewGroup.visible = prevPreview;
        }
        engine.renderer.render(engine.scene, engine.camera);
        engine.requestRender();
      }

      setShowCaptureMenu(false);

      if (action === "download") {
        const a = document.createElement("a");
        const safeName = (modelName || "booth_3d").replace(/\.[^/.]+$/, "");
        a.href = dataUrl;
        a.download = `${safeName}_view.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast("Đã lưu ảnh chụp 3D (PNG) về máy");
      } else if (action === "addToRender" && onAddRenderImage) {
        onAddRenderImage(dataUrl);
        showToast("Đã thêm ảnh góc nhìn 3D vào mục Ảnh Render của dự án");
      }
    },
    [modelName, onAddRenderImage, showToast]
  );

  // Rhino-style 3D Markup handlers (preserve unsaved draft strokes across session toggles)
  const startNewMarkupSession = useCallback(() => {
    setActivePassiveMarkupId(null);
    if (activeMarkupItems.length === 0) {
      setEditingMarkupId(null);
      setEditingMarkupName(`Ghi chú ${String(savedMarkups.length + 1).padStart(2, "0")}`);
    } else {
      showToast(`Tiếp tục bản nháp ghi chú (${activeMarkupItems.length} nét)`);
    }
    setShowMarkupsDrawer(false);
    setShowPartsDrawer(false);
    setShowMeasureList(false);
    setToolMode("markup");
  }, [activeMarkupItems.length, savedMarkups.length, showToast]);

  const handleRestoreSavedMarkup = useCallback(
    (mk: SavedViewportMarkup) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (mk.camera.fov && Math.abs(engine.camera.fov - mk.camera.fov) > 0.1) {
        engine.camera.fov = mk.camera.fov;
        engine.camera.updateProjectionMatrix();
      }
      engine.startCameraTransition(
        new THREE.Vector3(...mk.camera.position),
        new THREE.Vector3(...mk.camera.target)
      );
      if (!mk.visible) {
        setSavedMarkups((prev) => {
          const next = prev.map((item) =>
            item.id === mk.id ? { ...item, visible: true } : item
          );
          if (modelName) persistSavedMarkups(modelName, next);
          return next;
        });
      }
      setActivePassiveMarkupId(mk.id);
      setToolMode("orbit");
      setShowMarkupsDrawer(false);
      showToast(`Đã khôi phục ghi chú "${mk.name}"`);
    },
    [modelName, showToast]
  );

  const handleEditSavedMarkup = useCallback((mk: SavedViewportMarkup) => {
    const engine = engineRef.current;
    if (!engine) return;
    // Snap directly to exact saved viewpoint so vector strokes align pixel-for-pixel
    engine.fitPreset = null;
    engine.camera.position.set(...mk.camera.position);
    engine.controls.target.set(...mk.camera.target);
    if (mk.camera.fov) {
      engine.camera.fov = mk.camera.fov;
      engine.camera.updateProjectionMatrix();
    }
    engine.controls.update();
    engine.requestRender();

    setEditingMarkupId(mk.id);
    setEditingMarkupName(mk.name);
    setActiveMarkupItems([...mk.items]);
    setActivePassiveMarkupId(null);
    setShowMarkupsDrawer(false);
    setToolMode("markup");
  }, []);

  const handleSaveActiveMarkup = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || activeMarkupItems.length === 0) return;

    const camPos = engine.camera.position;
    const camTgt = engine.controls.target;
    const rect = engine.renderer.domElement.getBoundingClientRect();
    const aspectRatio = rect.height > 0 ? rect.width / rect.height : 16 / 9;

    engine.renderer.render(engine.scene, engine.camera);
    const thumbnailDataUrl = generateMarkupThumbnail(
      engine.renderer.domElement,
      activeMarkupItems
    );

    const now = Date.now();
    const cleanName =
      editingMarkupName.trim() || `Ghi chú ${String(savedMarkups.length + 1).padStart(2, "0")}`;

    let savedId = editingMarkupId;
    setSavedMarkups((prev) => {
      let next: SavedViewportMarkup[];
      if (editingMarkupId && prev.some((m) => m.id === editingMarkupId)) {
        next = prev.map((m) =>
          m.id === editingMarkupId
            ? {
                ...m,
                name: cleanName,
                updatedAt: now,
                camera: {
                  position: [camPos.x, camPos.y, camPos.z],
                  target: [camTgt.x, camTgt.y, camTgt.z],
                  fov: engine.camera.fov,
                },
                aspectRatio,
                items: [...activeMarkupItems],
                visible: true,
                thumbnailDataUrl,
              }
            : m
        );
      } else {
        savedId = `markup-${now}-${Math.random().toString(36).slice(2, 6)}`;
        const entry: SavedViewportMarkup = {
          id: savedId,
          name: cleanName,
          createdAt: now,
          updatedAt: now,
          camera: {
            position: [camPos.x, camPos.y, camPos.z],
            target: [camTgt.x, camTgt.y, camTgt.z],
            fov: engine.camera.fov,
          },
          aspectRatio,
          items: [...activeMarkupItems],
          visible: true,
          thumbnailDataUrl,
        };
        next = [entry, ...prev];
      }
      if (modelName) persistSavedMarkups(modelName, next);
      return next;
    });

    if (savedId) setEditingMarkupId(savedId);
    showToast(`Đã lưu ghi chú "${cleanName}" (${activeMarkupItems.length} nét)`);
  }, [activeMarkupItems, editingMarkupId, editingMarkupName, modelName, savedMarkups.length, showToast]);

  const handleToggleMarkupVisibility = useCallback(
    (markupId: string) => {
      setSavedMarkups((prev) => {
        const next = prev.map((m) =>
          m.id === markupId ? { ...m, visible: !m.visible } : m
        );
        if (modelName) persistSavedMarkups(modelName, next);
        return next;
      });
    },
    [modelName]
  );

  const handleRenameSavedMarkup = useCallback(
    (markupId: string, nextName: string) => {
      setSavedMarkups((prev) => {
        const next = prev.map((m) =>
          m.id === markupId ? { ...m, name: nextName, updatedAt: Date.now() } : m
        );
        if (modelName) persistSavedMarkups(modelName, next);
        return next;
      });
      if (editingMarkupId === markupId) {
        setEditingMarkupName(nextName);
      }
    },
    [editingMarkupId, modelName]
  );

  const handleDeleteSavedMarkup = useCallback(
    (markupId: string) => {
      setSavedMarkups((prev) => {
        const next = prev.filter((m) => m.id !== markupId);
        if (modelName) persistSavedMarkups(modelName, next);
        return next;
      });
      if (activePassiveMarkupId === markupId) {
        setActivePassiveMarkupId(null);
      }
      if (editingMarkupId === markupId) {
        setEditingMarkupId(null);
      }
      showToast("Đã xóa ghi chú");
    },
    [activePassiveMarkupId, editingMarkupId, modelName, showToast]
  );

  const handleExportMarkupComposite = useCallback(
    (action: "download" | "bvkt" | "render", targetMarkup?: SavedViewportMarkup) => {
      const engine = engineRef.current;
      if (!engine) return;

      const itemsToDraw = targetMarkup
        ? targetMarkup.items
        : toolMode === "markup"
        ? activeMarkupItems
        : activePassiveMarkup?.items ?? [];

      const title = targetMarkup
        ? targetMarkup.name
        : toolMode === "markup"
        ? editingMarkupName.trim() || "Ghi chú 3D"
        : activePassiveMarkup?.name || "Ghi chú 3D";

      // If exporting a saved markup directly from panel, temporarily align camera to its saved angle
      const prevPos = engine.camera.position.clone();
      const prevTgt = engine.controls.target.clone();
      const prevFov = engine.camera.fov;
      let cameraTemporarilyMoved = false;

      if (targetMarkup) {
        engine.camera.position.set(...targetMarkup.camera.position);
        engine.controls.target.set(...targetMarkup.camera.target);
        if (targetMarkup.camera.fov) {
          engine.camera.fov = targetMarkup.camera.fov;
          engine.camera.updateProjectionMatrix();
        }
        engine.controls.update();
        cameraTemporarilyMoved = true;
      }

      let dataUrl = "";
      try {
        dataUrl = withHighResViewportExport(engine.renderer, engine.isSoftwareGl, () => {
          engine.renderer.render(engine.scene, engine.camera);
          return compositeViewportWithMarkup(engine.renderer.domElement, itemsToDraw, {
            titleBadge: title,
            subtitle: modelName ? `${modelName} · Ghi chú 3D` : "Ghi chú 3D",
          });
        });
      } finally {
        if (cameraTemporarilyMoved) {
          engine.camera.position.copy(prevPos);
          engine.controls.target.copy(prevTgt);
          engine.camera.fov = prevFov;
          engine.camera.updateProjectionMatrix();
          engine.controls.update();
        }
        engine.renderer.render(engine.scene, engine.camera);
        engine.requestRender();
      }

      if (action === "download") {
        const a = document.createElement("a");
        const safeModel = (modelName || "booth_3d").replace(/\.[^/.]+$/, "");
        const safeTitle = title.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF_-]+/g, "_");
        a.href = dataUrl;
        a.download = `${safeModel}_${safeTitle}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast(`Đã xuất ảnh ghi chú "${title}" (.PNG)`);
      } else if (action === "bvkt" && onAddTechDrawings) {
        onAddTechDrawings([{ dataUrl, title: `Ghi chú 3D — ${title}` }]);
        showToast(`Đã chèn ảnh ghi chú "${title}" vào Bản vẽ kỹ thuật (BVKT)`);
      } else if (action === "render" && onAddRenderImage) {
        onAddRenderImage(dataUrl);
        showToast(`Đã thêm ảnh ghi chú "${title}" vào mục Ảnh Render`);
      }
    },
    [
      activeMarkupItems,
      activePassiveMarkup,
      editingMarkupName,
      modelName,
      onAddRenderImage,
      onAddTechDrawings,
      showToast,
      toolMode,
    ]
  );

  const handleBatchExportMarkups = useCallback(
    async (format: "pdf" | "png" | "bvkt", targets: SavedViewportMarkup[]) => {
      const engine = engineRef.current;
      if (!engine || targets.length === 0) return;

      setExportingMarkups(true);
      try {
        // Yield a frame so the loading state renders before capturing each angle
        await new Promise((resolve) =>
          document.hidden ? window.setTimeout(resolve, 0) : window.requestAnimationFrame(() => resolve(undefined))
        );

        const prevPos = engine.camera.position.clone();
        const prevTgt = engine.controls.target.clone();
        const prevFov = engine.camera.fov;

        const safeModel = (modelName || "Booth_3D").replace(/\.[^/.]+$/, "");
        const overallDimsText = overallRawSize
          ? formatWxHxD(overallRawSize, sourceScale, displayUnit)
          : undefined;

        const pages: MarkupExportPageInput[] = [];
        const pngFiles: { dataUrl: string; fileName: string }[] = [];
        const bvktItems: { dataUrl: string; title: string }[] = [];

        try {
          withHighResViewportExport(engine.renderer, engine.isSoftwareGl, () => {
            for (let i = 0; i < targets.length; i++) {
              const mk = targets[i];
              engine.camera.position.set(...mk.camera.position);
              engine.controls.target.set(...mk.camera.target);
              if (mk.camera.fov) {
                engine.camera.fov = mk.camera.fov;
                engine.camera.updateProjectionMatrix();
              }
              engine.controls.update();
              engine.renderer.render(engine.scene, engine.camera);

              const dataUrl = compositeViewportWithMarkup(
                engine.renderer.domElement,
                mk.items,
                format === "pdf"
                  ? undefined
                  : {
                      titleBadge: mk.name,
                      subtitle: modelName ? `${modelName} · Ghi chú 3D` : "Ghi chú 3D",
                    }
              );

              pages.push({
                title: mk.name,
                imageDataUrl: dataUrl,
                strokeCount: mk.items.length,
                updatedAt: mk.updatedAt,
              });

              const safeTitle = mk.name.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF_-]+/g, "_");
              const idxPrefix = String(i + 1).padStart(2, "0");
              pngFiles.push({
                dataUrl,
                fileName: `${safeModel}_${idxPrefix}_${safeTitle}.png`,
              });

              bvktItems.push({
                dataUrl,
                title: `Ghi chú 3D — ${mk.name}`,
              });
            }
          });
        } finally {
          engine.camera.position.copy(prevPos);
          engine.controls.target.copy(prevTgt);
          engine.camera.fov = prevFov;
          engine.camera.updateProjectionMatrix();
          engine.controls.update();
          engine.renderer.render(engine.scene, engine.camera);
          engine.requestRender();
        }

        if (format === "pdf") {
          await exportMarkupsToPdf(pages, {
            modelName: modelName || "Booth 3D",
            overallDimsText,
          });
          showToast(`Đã xuất file PDF gồm ${pages.length} ghi chú`);
        } else if (format === "png") {
          await triggerSequentialPngDownloads(pngFiles);
          showToast(
            pngFiles.length === 1
              ? `Đã xuất ảnh ghi chú "${targets[0].name}" (.PNG)`
              : `Đã xuất ${pngFiles.length} hình ảnh ghi chú (.PNG)`
          );
        } else if (format === "bvkt" && onAddTechDrawings) {
          onAddTechDrawings(bvktItems);
          showToast(`Đã chèn ${bvktItems.length} ghi chú vào Bản vẽ kỹ thuật (BVKT)`);
        }
      } catch (err) {
        console.error("Batch note export error:", err);
        showToast("Không thể xuất danh sách ghi chú. Vui lòng thử lại.");
      } finally {
        setExportingMarkups(false);
      }
    },
    [displayUnit, modelName, onAddTechDrawings, overallRawSize, showToast, sourceScale]
  );

  // Bộ bản vẽ AutoCAD: mặc định một tờ tổng thể và mỗi nhóm một tờ. Mẫu quá nhiều nhóm thì chỉ làm tờ tổng thể
  const preferFullSetForCad = useCallback(
    (picked: number) => {
      const all = orthoUnitMode === "group" ? allGroups.length : parts.length;
      if (picked === 0 || picked === all) setOrthoIncludeOverall(true);
      if (picked === 0 && allGroups.length <= 40) {
        setOrthoUnitMode("group");
        setOrthoSelectedGroupIds(allGroups.map((g) => g.id));
        setOrthoGroupParts(false);
      }
    },
    [allGroups, orthoUnitMode, parts.length]
  );

  // Mở hộp chọn khối để xuất bản vẽ
  const autoExportPickRef = useRef("");
  const openOrthoModal = useCallback(
    (preset?: { onlyGroupIds?: string[]; onlyPartUuids?: string[]; tab?: ExportTab }) => {
      setShowCaptureMenu(false);
      setShowShortcutsHelp(false);
      setShowPartsDrawer(false);
      setShowMeasureList(false);
      setOrthoPartSearch("");
      setExportModalTab(preset?.tab ?? "bvkt");
      const nested = [...new Set([...(preset?.onlyGroupIds ?? []), ...exportGroupIds])].filter((id) => treeIndexRef.current.parent.get(id));
      setOrthoNestedIds(nested);

      if (preset?.onlyGroupIds && preset.onlyGroupIds.length > 0) {
        setOrthoUnitMode("group");
        setOrthoIncludeOverall(false);
        setOrthoSelectedGroupIds([...preset.onlyGroupIds]);
        setOrthoGroupParts(false); // Mỗi nhóm một bản vẽ
      } else if (preset?.onlyPartUuids && preset.onlyPartUuids.length > 0) {
        setOrthoUnitMode("mesh");
        setOrthoIncludeOverall(false);
        setOrthoSelectedPartUuids([...preset.onlyPartUuids]);
        setOrthoGroupParts(preset.onlyPartUuids.length >= 2);
      } else {
        const chosen = orthoUnitMode === "group" ? orthoSelectedGroupIds : orthoSelectedPartUuids;
        // Lựa chọn do app tự tick lần trước thì được cập nhật theo quy cách mới gắn; người dùng tự tick thì giữ
        const hasChecked = chosen.length > 0 && chosen.join() !== autoExportPickRef.current;
        const taggedPick = exportGroupIds.length > 0 ? exportGroupIds : taggedPartUuids;
        if (!hasChecked && taggedPick.length > 0) {
          const byGroup = exportGroupIds.length > 0;
          setOrthoUnitMode(byGroup ? "group" : "mesh");
          if (byGroup) setOrthoSelectedGroupIds(taggedPick);
          else setOrthoSelectedPartUuids(taggedPick);
          setOrthoGroupParts(false);
          setOrthoIncludeOverall(true);
          autoExportPickRef.current = taggedPick.join();
        } else if (preset?.tab === "cad") {
          preferFullSetForCad(hasChecked ? chosen.length : 0);
        } else if (!orthoIncludeOverall && !hasChecked) {
          setOrthoIncludeOverall(true);
        }
      }
      setShowOrthoModal(true);
    },
    [
      orthoIncludeOverall,
      orthoUnitMode,
      orthoSelectedGroupIds,
      orthoSelectedPartUuids,
      exportGroupIds,
      taggedPartUuids,
      preferFullSetForCad,
    ]
  );

  const toggleOrthoGroupId = useCallback((groupId: string) => {
    setOrthoSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  }, []);

  const toggleOrthoPartUuid = useCallback((uuid: string) => {
    setOrthoSelectedPartUuids((prev) =>
      prev.includes(uuid) ? prev.filter((id) => id !== uuid) : [...prev, uuid]
    );
  }, []);

  // Filtered Groups & Parts inside BVKT modal
  /** Khối ngoài cùng; khối bên trong nhóm chỉ hiện khi đã gắn quy cách hoặc được chọn để xuất, vì cả nhóm đã gồm nó */
  const [orthoNestedIds, setOrthoNestedIds] = useState<string[]>([]);
  const orthoGroupRows = useMemo(
    () =>
      groupTree.flatMap((top) => [
        { info: readNode(top), inside: "" },
        ...orthoNestedIds
          .map((id) => treeIndex.byId.get(id))
          .filter((n): n is GroupNode => Boolean(n && treeIndex.parent.get(n.id) && pathOf(treeIndex, n.id)[0].id === top.id))
          .map((n) => ({ info: readNode(n), inside: pathOf(treeIndex, n.id).map((p) => p.name).join(" › ") })),
      ]),
    [groupTree, orthoNestedIds, readNode, treeIndex]
  );
  const filteredOrthoGroups = useMemo(() => {
    const q = orthoPartSearch.trim().toLowerCase();
    return q ? orthoGroupRows.filter((g) => g.info.name.toLowerCase().includes(q)) : orthoGroupRows;
  }, [orthoGroupRows, orthoPartSearch]);

  const filteredOrthoParts = useMemo(() => {
    const q = orthoPartSearch.trim().toLowerCase();
    if (!q) return parts;
    return parts.filter((p) => p.name.toLowerCase().includes(q));
  }, [parts, orthoPartSearch]);

  const activeOrthoSelectionCount =
    orthoUnitMode === "group" ? orthoSelectedGroupIds.length : orthoSelectedPartUuids.length;

  // Live count of targets & expected PDF pages for BVKT modal footer
  const orthoTargetCount = useMemo(() => {
    let count = orthoIncludeOverall ? 1 : 0;
    if (activeOrthoSelectionCount > 0) {
      count += orthoGroupParts && activeOrthoSelectionCount >= 2 ? 1 : activeOrthoSelectionCount;
    }
    return count;
  }, [orthoIncludeOverall, activeOrthoSelectionCount, orthoGroupParts]);

  // Bộ lọc "Ẩn đã gắn" chỉ để nhìn: bản vẽ AutoCAD chỉ thiếu khối người dùng tự ẩn
  const hiddenInExport = exportModalTab === "bvkt" ? hiddenPartUuids.length : manualHiddenRef.current.length;

  const orthoExpectedSheets =
    orthoTargetCount * (orthoLayoutMode === "combined2x2" ? 1 : 4);
  const orthoExpectedPdfPages =
    orthoExpectedSheets + (orthoIncludeCover && orthoTargetCount > 0 ? 1 : 0);

  // Execute batch Orthographic BVKT export (PDF, Insert into App Technical Drawings, or PNG)
  const handleRunOrthoExport = useCallback(
    (action: "pdf" | "insertApp" | "png") => {
      const engine = engineRef.current;
      if (!engine || !overallRawSize) return;

      const meshMap = new Map(engine.modelMeshes.map((m) => [m.uuid, m]));
      const targets: OrthoExportTargetItem[] = [];
      if (orthoIncludeOverall) {
        targets.push({
          id: "overall",
          name: "Toàn bộ gian hàng (Tổng thể)",
        });
      }

      if (orthoUnitMode === "group" && orthoSelectedGroupIds.length > 0) {
        const resolvedGroups: { group: ModelGroupInfo; meshes: THREE.Mesh[] }[] = [];
        for (const gid of orthoSelectedGroupIds) {
          const grp = groupById(gid);
          if (!grp) continue;
          const meshes = grp.meshUuids
            .map((u) => meshMap.get(u))
            .filter((m): m is THREE.Mesh => Boolean(m));
          if (meshes.length > 0) {
            resolvedGroups.push({ group: grp, meshes });
          }
        }

        if (orthoGroupParts && resolvedGroups.length >= 2) {
          const mergedSet = new Set<THREE.Mesh>();
          resolvedGroups.forEach((rg) => rg.meshes.forEach((m) => mergedSet.add(m)));
          const combinedSpecs = Array.from(
            new Set(
              resolvedGroups
                .map(({ group }) => specTextOf(group))
                .filter(Boolean)
            )
          ).join(" | ");
          targets.push({
            id: "cluster-groups",
            name: orthoClusterName.trim() || `Cụm tổng hợp (${resolvedGroups.length} nhóm)`,
            targetMeshes: Array.from(mergedSet),
            productionSpec: combinedSpecs || undefined,
          });
        } else {
          resolvedGroups.forEach(({ group, meshes }) => {
            targets.push({
              id: group.id,
              name: group.name,
              targetMeshes: meshes,
              productionSpec: specTextOf(group) || undefined,
            });
          });
        }
      } else if (orthoUnitMode === "mesh" && orthoSelectedPartUuids.length > 0) {
        const selectedMeshes: { part: PartInfo; mesh: THREE.Mesh }[] = [];
        for (const uuid of orthoSelectedPartUuids) {
          const part = parts.find((p) => p.uuid === uuid);
          const mesh = meshMap.get(uuid);
          if (part && mesh) {
            selectedMeshes.push({ part, mesh });
          }
        }

        if (orthoGroupParts && selectedMeshes.length >= 2) {
          const combinedSpecs = Array.from(
            new Set(
              selectedMeshes
                .map(({ part }) => formatSpecSummary(specMap[`part:${part.uuid}`]))
                .filter(Boolean)
            )
          ).join(" | ");
          targets.push({
            id: "cluster",
            name: orthoClusterName.trim() || `Cụm chi tiết (${selectedMeshes.length} chi tiết)`,
            targetMeshes: selectedMeshes.map((s) => s.mesh),
            productionSpec: combinedSpecs || undefined,
          });
        } else {
          selectedMeshes.forEach(({ part, mesh }) => {
            targets.push({
              id: part.uuid,
              name: part.name,
              targetMeshes: [mesh],
              productionSpec: formatSpecSummary(specMap[`part:${part.uuid}`]) || undefined,
            });
          });
        }
      }

      if (targets.length === 0) {
        showToast("Hãy chọn ít nhất 1 hạng mục hoặc nhóm để xuất BVKT");
        return;
      }

      setExportingOrtho(true);

      // Run on next frame so button loading indicator paints cleanly
      window.requestAnimationFrame(() => {
        // Temporarily clear orange highlight so isolated selected parts render in true colors/textures
        const prevSelectedUuids = [...selectedPartUuidsRef.current];
        engine.clearSelectedHighlight();

        try {
          const effectiveLayout: OrthoLayoutMode =
            action === "png" ? "combined2x2" : orthoLayoutMode;
          const batch = engine.withPlainLook(() => generateOrthoBatchSheets({
            renderer: engine.renderer,
            scene: engine.scene,
            activeCamera: engine.camera,
            modelRoot: engine.modelRoot,
            allModelMeshes: engine.modelMeshes,
            helperObjectsToHide: [
              engine.gridHelper,
              engine.edgeGroup,
              engine.overallBoxGroup,
              engine.selectedBoxGroup,
              engine.openBoxGroup,
              engine.measureGroup,
              engine.previewGroup,
              engine.contactShadowMesh,
            ],
            modelName: modelName || "Booth 3D",
            sourceScale,
            displayUnit,
            targets: action === "png" ? [targets[0]] : targets,
            layoutMode: effectiveLayout,
            includeSummaryCover: action === "pdf" && orthoIncludeCover,
          }));

          if (action === "pdf") {
            const totalPages = exportOrthoBatchToPdf(batch, modelName || "Booth_3D");
            setShowOrthoModal(false);
            showToast(`Đã xuất file PDF BVKT (${totalPages} trang A4 ngang)`);
          } else if (action === "insertApp" && onAddTechDrawings) {
            onAddTechDrawings(
              batch.sheets.map(({ dataUrl, title }) => ({ dataUrl, title }))
            );
            setShowOrthoModal(false);
            showToast(
              `Đã chèn ${batch.sheets.length} trang mặt chiếu 2D vào mục Bản vẽ kỹ thuật`
            );
          } else if (action === "png" && batch.sheets[0]) {
            const first = batch.sheets[0];
            const a = document.createElement("a");
            const safeName = (first.itemName || modelName || "booth_3d")
              .replace(/\.[^/.]+$/, "")
              .replace(/[^\p{L}\p{N}_-]+/gu, "_");
            a.href = first.dataUrl;
            a.download = `${safeName}_4_mat_chieu.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setShowOrthoModal(false);
            showToast(`Đã tải ảnh 4 mặt chiếu PNG: ${first.itemName}`);
          }
        } catch (err) {
          console.error("Orthographic BVKT export error:", err);
          showToast(
            err instanceof Error
              ? err.message
              : "Không thể xuất bộ bản vẽ kỹ thuật 2D cho lựa chọn này"
          );
        } finally {
          if (prevSelectedUuids.length > 0) {
            const meshes = engine.modelMeshes.filter((m) => prevSelectedUuids.includes(m.uuid));
            engine.applySelectedHighlights(meshes);
          }
          setExportingOrtho(false);
        }
      });
    },
    [
      overallRawSize,
      orthoUnitMode,
      orthoIncludeOverall,
      orthoSelectedGroupIds,
      orthoSelectedPartUuids,
      orthoGroupParts,
      orthoClusterName,
      orthoLayoutMode,
      orthoIncludeCover,
      groupById,
      specTextOf,
      parts,
      specMap,
      modelName,
      sourceScale,
      displayUnit,
      onAddTechDrawings,
      showToast,
    ]
  );

  // Capture 3D orthographic views once and open interactive BVKT Preview & Direct Editor
  const handleOpenBvktPreview = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !overallRawSize) return;

    const meshMap = new Map(engine.modelMeshes.map((m) => [m.uuid, m]));
    const targets: OrthoExportTargetItem[] = [];
    if (orthoIncludeOverall) {
      targets.push({
        id: "overall",
        name: "Toàn bộ gian hàng (Tổng thể)",
      });
    }

    if (orthoUnitMode === "group" && orthoSelectedGroupIds.length > 0) {
      const resolvedGroups: { group: ModelGroupInfo; meshes: THREE.Mesh[] }[] = [];
      for (const gid of orthoSelectedGroupIds) {
        const grp = groupById(gid);
        if (!grp) continue;
        const meshes = grp.meshUuids
          .map((u) => meshMap.get(u))
          .filter((m): m is THREE.Mesh => Boolean(m));
        if (meshes.length > 0) {
          resolvedGroups.push({ group: grp, meshes });
        }
      }

      if (orthoGroupParts && resolvedGroups.length >= 2) {
        const mergedSet = new Set<THREE.Mesh>();
        resolvedGroups.forEach((rg) => rg.meshes.forEach((m) => mergedSet.add(m)));
        const combinedSpecs = Array.from(
          new Set(
            resolvedGroups
              .map(({ group }) => specTextOf(group))
              .filter(Boolean)
          )
        ).join(" | ");
        targets.push({
          id: "cluster-groups",
          name: orthoClusterName.trim() || `Cụm tổng hợp (${resolvedGroups.length} nhóm)`,
          targetMeshes: Array.from(mergedSet),
          productionSpec: combinedSpecs || undefined,
        });
      } else {
        resolvedGroups.forEach(({ group, meshes }) => {
          targets.push({
            id: group.id,
            name: group.name,
            targetMeshes: meshes,
            productionSpec: specTextOf(group) || undefined,
          });
        });
      }
    } else if (orthoUnitMode === "mesh" && orthoSelectedPartUuids.length > 0) {
      const selectedMeshes: { part: PartInfo; mesh: THREE.Mesh }[] = [];
      for (const uuid of orthoSelectedPartUuids) {
        const part = parts.find((p) => p.uuid === uuid);
        const mesh = meshMap.get(uuid);
        if (part && mesh) {
          selectedMeshes.push({ part, mesh });
        }
      }

      if (orthoGroupParts && selectedMeshes.length >= 2) {
        const combinedSpecs = Array.from(
          new Set(
            selectedMeshes
              .map(({ part }) => formatSpecSummary(specMap[`part:${part.uuid}`]))
              .filter(Boolean)
          )
        ).join(" | ");
        targets.push({
          id: "cluster",
          name: orthoClusterName.trim() || `Cụm chi tiết (${selectedMeshes.length} chi tiết)`,
          targetMeshes: selectedMeshes.map((s) => s.mesh),
          productionSpec: combinedSpecs || undefined,
        });
      } else {
        selectedMeshes.forEach(({ part, mesh }) => {
          targets.push({
            id: part.uuid,
            name: part.name,
            targetMeshes: [mesh],
            productionSpec: formatSpecSummary(specMap[`part:${part.uuid}`]) || undefined,
          });
        });
      }
    }

    if (targets.length === 0) {
      showToast("Hãy chọn ít nhất 1 hạng mục hoặc nhóm để xem trước BVKT");
      return;
    }

    setExportingOrtho(true);
    window.requestAnimationFrame(() => {
      const prevSelectedUuids = [...selectedPartUuidsRef.current];
      engine.clearSelectedHighlight();
      try {
        const { overallRawSize: capturedOverall, capturedTargets } =
          engine.withPlainLook(() => captureOrthoTargetsForPreview({
            renderer: engine.renderer,
            scene: engine.scene,
            activeCamera: engine.camera,
            modelRoot: engine.modelRoot,
            allModelMeshes: engine.modelMeshes,
            helperObjectsToHide: [
              engine.gridHelper,
              engine.edgeGroup,
              engine.overallBoxGroup,
              engine.selectedBoxGroup,
              engine.openBoxGroup,
              engine.measureGroup,
              engine.previewGroup,
              engine.contactShadowMesh,
            ],
            targets,
          }));

        const specByTargetId = new Map(
          targets.map((t) => [t.id, t.productionSpec || ""])
        );

        const initialItems: EditableBvktTargetItem[] = capturedTargets.map((ct, idx) => ({
          id: ct.id,
          enabled: true,
          sheetCode: `KT-${String(idx + 1).padStart(2, "0")}`,
          itemName: ct.defaultName,
          productionSpec: specByTargetId.get(ct.id) || "",
          showSpecStrip: Boolean(specByTargetId.get(ct.id)),
          overrideW: "",
          overrideH: "",
          overrideD: "",
          visibleViews: {
            top: true,
            front: true,
            left: true,
            right: true,
          },
        }));

        setBvktPreviewSession({
          overallRawSize: capturedOverall,
          capturedTargets,
          initialItems,
          initialSettings: {
            projectTitle: modelName || "Booth 3D",
            displayUnit,
            layoutMode: orthoLayoutMode,
            includeCover: orthoIncludeCover,
            showGrid: true,
            showDimensions: true,
            dimFontScale: "md",
            coverFooterNote: "",
          },
        });
        setShowOrthoModal(false);
      } catch (err) {
        console.error("BVKT preview capture error:", err);
        showToast(
          err instanceof Error
            ? err.message
            : "Không thể tạo bản xem trước BVKT cho lựa chọn này"
        );
      } finally {
        if (prevSelectedUuids.length > 0) {
          const meshes = engine.modelMeshes.filter((m) => prevSelectedUuids.includes(m.uuid));
          engine.applySelectedHighlights(meshes);
        }
        setExportingOrtho(false);
      }
    });
  }, [
    overallRawSize,
    orthoUnitMode,
    orthoIncludeOverall,
    orthoSelectedGroupIds,
    orthoSelectedPartUuids,
    orthoGroupParts,
    orthoClusterName,
    orthoLayoutMode,
    orthoIncludeCover,
    groupById,
    specTextOf,
    parts,
    specMap,
    modelName,
    displayUnit,
    showToast,
  ]);

  /** Các hạng mục đang tick trong hộp xuất file, kèm khối 3D và quy cách */
  const pickedTargets = useCallback(
    (modelMeshes: THREE.Mesh[]): PickedTarget[] => {
      const meshMap = new Map(modelMeshes.map((m) => [m.uuid, m]));
      const targets: PickedTarget[] = [];

      if (orthoUnitMode === "group" && orthoSelectedGroupIds.length > 0) {
        const resolvedGroups: { group: ModelGroupInfo; meshes: THREE.Mesh[] }[] = [];
        for (const gid of orthoSelectedGroupIds) {
          const grp = groupById(gid);
          if (!grp) continue;
          const meshes = grp.meshUuids
            .map((u) => meshMap.get(u))
            .filter((m): m is THREE.Mesh => Boolean(m));
          if (meshes.length > 0) {
            resolvedGroups.push({ group: grp, meshes });
          }
        }

        if (orthoGroupParts && resolvedGroups.length >= 2) {
          const mergedSet = new Set<THREE.Mesh>();
          resolvedGroups.forEach((rg) => rg.meshes.forEach((m) => mergedSet.add(m)));
          const combinedSpecs = Array.from(
            new Set(
              resolvedGroups
                .map(({ group }) => specTextOf(group))
                .filter(Boolean)
            )
          ).join(" | ");
          targets.push({
            id: "cluster-groups",
            name: orthoClusterName.trim() || `Cụm tổng hợp (${resolvedGroups.length} nhóm)`,
            meshes: Array.from(mergedSet),
            productionSpec: combinedSpecs || undefined,
          });
        } else {
          resolvedGroups.forEach(({ group, meshes }) => {
            targets.push({
              id: group.id,
              name: group.name,
              meshes,
              productionSpec: specTextOf(group) || undefined,
            });
          });
        }
      } else if (orthoUnitMode === "mesh" && orthoSelectedPartUuids.length > 0) {
        const selectedMeshes: { part: PartInfo; mesh: THREE.Mesh }[] = [];
        for (const uuid of orthoSelectedPartUuids) {
          const part = parts.find((p) => p.uuid === uuid);
          const mesh = meshMap.get(uuid);
          if (part && mesh) {
            selectedMeshes.push({ part, mesh });
          }
        }

        if (orthoGroupParts && selectedMeshes.length >= 2) {
          const combinedSpecs = Array.from(
            new Set(
              selectedMeshes
                .map(({ part }) => formatSpecSummary(specMap[`part:${part.uuid}`]))
                .filter(Boolean)
            )
          ).join(" | ");
          targets.push({
            id: "cluster",
            name: orthoClusterName.trim() || `Cụm chi tiết (${selectedMeshes.length} chi tiết)`,
            meshes: selectedMeshes.map((s) => s.mesh),
            productionSpec: combinedSpecs || undefined,
          });
        } else {
          selectedMeshes.forEach(({ part, mesh }) => {
            targets.push({
              id: part.uuid,
              name: part.name,
              meshes: [mesh],
              productionSpec: formatSpecSummary(specMap[`part:${part.uuid}`]) || undefined,
            });
          });
        }
      }

      return targets;
    },
    [
      orthoUnitMode,
      orthoSelectedGroupIds,
      orthoSelectedPartUuids,
      orthoGroupParts,
      orthoClusterName,
      groupById,
      specTextOf,
      parts,
      specMap,
    ]
  );

  /** Mở màn hình dàn bản vẽ AutoCAD cho các hạng mục đang tick */
  const handleOpenCadStudio = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    // Khối người dùng tự ẩn thì không vẽ; khối bị bộ lọc "Ẩn đã gắn" ẩn thì vẫn vẽ
    const hidden = new Set(manualHiddenRef.current);
    const mm = getScaleToMm(sourceScale);
    // Cùng một khối ở tờ tổng thể và tờ chi tiết thì dùng chung một nguồn mặt lưới
    const read = new Map<string, TriangleSource[]>();
    const sourcesOf = (m: THREE.Mesh) => {
      let s = read.get(m.uuid);
      if (!s) read.set(m.uuid, (s = worldTriangles([m], mm)));
      return s;
    };
    const toPart = (id: string, name: string, meshes: THREE.Mesh[], spec = ""): DrawingPart & { shown: boolean } => {
      const shown = meshes.filter((m) => !hidden.has(m.uuid));
      return { id, name, spec, sources: shown.flatMap(sourcesOf), shown: shown.length > 0 };
    };
    const picked = pickedTargets(engine.modelMeshes);
    const details = picked.map((t) => toPart(t.id, t.name, t.meshes, t.productionSpec)).filter((p) => p.shown);

    const overall: (DrawingPart & { shown: boolean })[] = [];
    if (orthoIncludeOverall) {
      const owners = new Map<string, { name: string; spec: string; meshes: THREE.Mesh[] }>();
      const partName = new Map(parts.map((p) => [p.uuid, p.name]));
      for (const mesh of engine.modelMeshes) {
        const top = ownerAt(treeIndex, null, mesh.uuid)?.node;
        const group = top && readNode(top);
        const id = group?.id ?? mesh.uuid;
        const owner = owners.get(id);
        if (owner) owner.meshes.push(mesh);
        else
          owners.set(id, {
            name: group?.name ?? partName.get(mesh.uuid) ?? "Chi tiết",
            spec: group ? specTextOf(group) : "",
            meshes: [mesh],
          });
      }
      for (const [id, o] of owners) overall.push(toPart(id, o.name, o.meshes, o.spec));
    }
    const shownOverall = overall.filter((p) => p.shown);
    if (details.length + shownOverall.length === 0) {
      showToast(
        picked.length > 0 || orthoIncludeOverall
          ? "Các khối đã chọn đều đang ẩn. Hãy hiện lại rồi thử lại."
          : "Hãy chọn ít nhất 1 hạng mục để vẽ"
      );
      return;
    }
    setShowOrthoModal(false);
    setCadRequest({ overall: shownOverall, overallTitle: "Bản vẽ tổng thể", details });
  }, [pickedTargets, orthoIncludeOverall, sourceScale, parts, treeIndex, readNode, specTextOf, showToast]);

  // Apply hidden/isolated mesh visibility cleanly on the Three.js scene
  const paintHiddenPartUuids = useCallback((nextHidden: string[]) => {
    const engine = engineRef.current;
    const deduped = Array.from(new Set(nextHidden));
    const hiddenSet = new Set(deduped);
    hiddenPartUuidsRef.current = deduped;
    setHiddenPartUuids(deduped);

    if (engine) {
      for (const mesh of engine.modelMeshes) {
        mesh.visible = !hiddenSet.has(mesh.uuid);
      }
      engine.edges?.refresh();
      // Remove hidden meshes from active selection
      if (hiddenSet.size > 0 && selectedPartUuidsRef.current.length > 0) {
        const remaining = selectedPartUuidsRef.current.filter((u) => !hiddenSet.has(u));
        if (remaining.length !== selectedPartUuidsRef.current.length) {
          selectedPartUuidsRef.current = remaining;
          setSelectedPartUuids(remaining);
          const remSet = new Set(remaining);
          engine.applySelectedHighlights(engine.modelMeshes.filter((m) => remSet.has(m.uuid)));
        }
      }
      engine.requestRender();
    }
  }, []);

  const hideState = useCallback((): HideState => {
    const engine = engineRef.current;
    return {
      manual: [...manualHiddenRef.current],
      view: specViewRef.current,
      isolated: isolatedRef.current,
      camera: engine ? { position: engine.camera.position.clone(), target: engine.controls.target.clone(), fov: engine.camera.fov } : undefined,
    };
  }, []);

  /** Người dùng (hoặc Trợ lý AI) ẩn/hiện khối: `nextHidden` là toàn bộ khối phải ẩn sau lệnh này. */
  const applyHiddenPartUuids = useCallback(
    (nextHidden: string[], nextIsolated: Isolation | null = null) => {
      remember({ hide: hideState() });
      const { manual, keepView } = resolveManualHidden(nextHidden, specHiddenRef.current);
      manualHiddenRef.current = manual;
      if (!keepView) {
        specHiddenRef.current = [];
        setSpecView("all");
      }
      isolatedRef.current = nextIsolated;
      setIsolated(nextIsolated);
      paintHiddenPartUuids([...manual, ...specHiddenRef.current]);
    },
    [hideState, paintHiddenPartUuids, remember]
  );

  const restoreHideState = useCallback(
    (state: HideState, moveCamera: boolean) => {
      const engine = engineRef.current;
      manualHiddenRef.current = state.manual;
      specHiddenRef.current = hiddenBySpecView(state.view, partsRef.current, everyGroupRef.current, specMapRef.current);
      setSpecView(state.view);
      isolatedRef.current = state.isolated;
      setIsolated(state.isolated);
      paintHiddenPartUuids([...state.manual, ...specHiddenRef.current]);
      if (engine && moveCamera && state.camera && state.camera.fov === engine.camera.fov) engine.startCameraTransition(state.camera.position, state.camera.target);
    },
    [paintHiddenPartUuids]
  );

  /** Chỉ hiện các chi tiết này, ẩn hết xung quanh và đưa góc nhìn tới đó */
  const isolateUuids = useCallback(
    (uuids: string[], name: string) => {
      const engine = engineRef.current;
      if (!engine || uuids.length === 0) return;
      const keep = new Set(uuids);
      const back = isolatedRef.current?.back ?? hideState();
      applyHiddenPartUuids(engine.modelMeshes.map((m) => m.uuid).filter((u) => !keep.has(u)), { name, uuids, back });
      focusOnRef.current(uuids, true);
    },
    [applyHiddenPartUuids, hideState]
  );

  /** Bỏ chế độ chỉ hiện một khối: khối nào ẩn, góc nhìn nào trước đó đều trả lại */
  const leaveIsolation = useCallback(() => {
    const now = isolatedRef.current;
    if (!now) return;
    remember({ hide: hideState() });
    restoreHideState(now.back, true);
  }, [hideState, remember, restoreHideState]);

  const closeViewportMenu = useCallback(() => setViewportMenu(null), []);

  /** Hoàn tác (hoặc làm lại) lần ẩn hiện, gộp, tách nhóm, đổi tên gần nhất */
  const stepHistory = useCallback(
    (back: boolean) => {
      const [from, to] = back ? [pastRef, futureRef] : [futureRef, pastRef];
      const last = from.current.at(-1);
      if (!last) {
        showToast(back ? "Chưa có gì để hoàn tác" : "Không còn gì để làm lại");
        return;
      }
      from.current = from.current.slice(0, -1);
      if ("hide" in last) {
        to.current = [...to.current, { hide: hideState() }];
        restoreHideState(last.hide, Boolean(last.hide.isolated) !== Boolean(isolatedRef.current));
      } else to.current = [...to.current, { edit: applyTreeEdit(last.edit) }];
      showToast(`${back ? "Đã hoàn tác" : "Đã làm lại"}: ${"hide" in last ? "ẩn hiện" : last.edit.label}`);
    },
    [applyTreeEdit, hideState, restoreHideState, showToast]
  );

  // Bộ lọc luôn bám theo quy cách hiện tại: đang ẩn khối đã gắn mà gắn thêm thì khối đó ẩn theo
  useEffect(() => {
    if (specView !== "all" && taggedUuidSet.size === 0) {
      setSpecView("all");
      return;
    }
    const next = hiddenBySpecView(specView, parts, everyGroup, specMap);
    if (next.length === 0 && specHiddenRef.current.length === 0) return;
    specHiddenRef.current = next;
    paintHiddenPartUuids([...manualHiddenRef.current, ...next]);
  }, [specView, parts, everyGroup, specMap, taggedUuidSet, paintHiddenPartUuids]);

  const toggleUuidsHidden = useCallback(
    (uuids: string[]) => {
      const hidden = new Set(hiddenPartUuidsRef.current);
      const allHidden = uuids.every((u) => hidden.has(u));
      uuids.forEach((u) => (allHidden ? hidden.delete(u) : hidden.add(u)));
      applyHiddenPartUuids([...hidden]);
    },
    [applyHiddenPartUuids]
  );

  // Build real-time structured 3D scene context for the embedded AI Assistant
  const getAiSceneContext = useCallback((maxGroups = 140): Viewer3DSceneContext => {
    const engine = engineRef.current;
    const currentGroups = allGroupsRef.current;
    const currentSpecMap = specMapRef.current;
    const hiddenSet = new Set(hiddenPartUuidsRef.current);
    const selSet = new Set(selectedPartUuidsRef.current);

    const toMm = (raw: number) => Math.round(convertSceneValue(raw, sourceScale, "mm"));
    const projVec = new THREE.Vector3();

    const groupContexts: Viewer3DGroupContext[] = currentGroups.slice(0, maxGroups).map((grp) => {
      const node = treeIndexRef.current.byId.get(grp.id);
      const specSummary = innerSpecText(node, currentSpecMap);
      const inner = node?.children?.filter((c) => c.children) ?? [];
      const isHidden = grp.meshUuids.length > 0 && grp.meshUuids.every((u) => hiddenSet.has(u));
      const isSelected = grp.meshUuids.length > 0 && grp.meshUuids.some((u) => selSet.has(u));

      let screenX: number | undefined;
      let screenY: number | undefined;
      if (engine && !isHidden) {
        projVec.set(grp.rawCenter.x, grp.rawCenter.y, grp.rawCenter.z).project(engine.camera);
        if (projVec.z >= -1 && projVec.z <= 1) {
          const nx = (projVec.x + 1) * 0.5;
          const ny = (1 - projVec.y) * 0.5;
          if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
            screenX = Number(nx.toFixed(3));
            screenY = Number(ny.toFixed(3));
          }
        }
      }

      return {
        id: grp.id,
        name: grp.name,
        layer: grp.layer,
        subGroups: inner.length > 0 ? inner.slice(0, 20).map((c) => ({ id: c.id, name: c.name ?? "", meshCount: meshesOf(c).length })) : undefined,
        meshCount: grp.meshCount,
        wMm: toMm(grp.rawSize.x),
        hMm: toMm(grp.rawSize.y),
        dMm: toMm(grp.rawSize.z),
        minYMm: toMm(grp.rawMinY),
        hidden: isHidden,
        selected: isSelected,
        hasSpec: Boolean(specSummary),
        specSummary: specSummary || undefined,
        screenX,
        screenY,
      };
    });

    const selectedGroupsNow = groupContexts.filter((g) => g.selected);

    return {
      hasModel: Boolean(overallRawSize),
      modelName: modelName || "",
      displayUnit,
      sourceScale,
      overallDimsText: overallRawSize
        ? formatWxHxD(overallRawSize, sourceScale, displayUnit)
        : "",
      overallMm: overallRawSize
        ? {
            w: toMm(overallRawSize.x),
            h: toMm(overallRawSize.y),
            d: toMm(overallRawSize.z),
          }
        : undefined,
      totalParts: partsRef.current.length,
      totalGroups: currentGroups.length,
      hiddenMeshCount: hiddenPartUuidsRef.current.length,
      selectedGroupIds: selectedGroupsNow.map((g) => g.id),
      selectedGroupNames: selectedGroupsNow.map((g) => g.name),
      selectedMeshCount: selectedPartUuidsRef.current.length,
      toolMode: toolModeRef.current,
      selectByGroup: selectByGroupRef.current,
      showGrid,
      showOverallBox,
      showSpecPins,
      darkStudio,
      measurementCount: measurementsRef.current.length,
      taggedSpecCount,
      groups: groupContexts,
      savedNotes: savedMarkupsRef.current.map((mk) => ({
        id: mk.id,
        name: mk.name,
        strokeCount: mk.items.length,
        visible: mk.visible,
      })),
      specPresets: allSpecPresets.map((p) => ({
        id: p.id,
        category: p.category,
        title: p.title,
        summary: p.summary,
      })),
    };
  }, [
    allSpecPresets,
    darkStudio,
    displayUnit,
    modelName,
    overallRawSize,
    showGrid,
    showOverallBox,
    showSpecPins,
    sourceScale,
    taggedSpecCount,
  ]);

  // Capture lightweight JPEG snapshot of live 3D viewport for Gemini visual understanding
  const captureViewportForAi = useCallback((): string | undefined => {
    const engine = engineRef.current;
    if (!engine) return undefined;
    try {
      engine.renderer.render(engine.scene, engine.camera);
      const src = engine.renderer.domElement;
      const srcW = src.width || 800;
      const srcH = src.height || 450;
      const targetW = Math.min(840, srcW);
      const targetH = Math.max(1, Math.round((srcH / srcW) * targetW));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return undefined;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, 0, 0, targetW, targetH);
      return canvas.toDataURL("image/jpeg", 0.78);
    } catch {
      return undefined;
    }
  }, []);

  // Execute tool calls returned by Gemini directly on the live 3D scene & viewer state
  const executeAiFunctionCalls = useCallback(
    async (
      calls: Viewer3DFunctionCall[]
    ): Promise<{ results: Viewer3DFunctionResult[]; logs: Viewer3DActionLog[] }> => {
      const results: Viewer3DFunctionResult[] = [];
      const logs: Viewer3DActionLog[] = [];
      const engine = engineRef.current;

      const pushOutcome = (
        call: Viewer3DFunctionCall,
        ok: boolean,
        label: string,
        detail: string,
        payload?: Record<string, unknown>
      ) => {
        logs.push({
          id: `${call.id}-${logs.length}`,
          toolName: call.name,
          label,
          ok,
          detail,
        });
        results.push({
          type: "function_result",
          call_id: call.id,
          name: call.name,
          result: JSON.stringify({ ok, detail, ...(payload || {}) }),
        });
      };

      const resolveGroupsByIds = (ids: unknown): ModelGroupInfo[] => {
        if (!Array.isArray(ids)) return [];
        const idStrings = ids.filter((v): v is string => typeof v === "string");
        const grpMap = new Map(everyGroupRef.current.map((g) => [g.id, g]));
        const found: ModelGroupInfo[] = [];
        for (const id of idStrings) {
          const exact = grpMap.get(id);
          if (exact) {
            found.push(exact);
            continue;
          }
          // Fallback match by case-insensitive group name if AI passed name instead of id
          const byName = everyGroupRef.current.find(
            (g) => g.name.toLowerCase() === id.toLowerCase()
          );
          if (byName) found.push(byName);
        }
        return found;
      };

      for (const call of calls) {
        const args = call.arguments || {};

        if (!engine && call.name !== "open_panel" && call.name !== "configure_viewer") {
          pushOutcome(call, false, "Chưa sẵn sàng khung 3D", "Chưa nạp mô hình 3D vào trình xem.");
          continue;
        }

        try {
          switch (call.name) {
            case "set_camera_view": {
              if (!engine) break;
              const focusGroups = resolveGroupsByIds(args.focusGroupIds);
              if (focusGroups.length > 0) {
                const uuids = Array.from(new Set(focusGroups.flatMap((g) => g.meshUuids)));
                focusCameraOnPartUuids(uuids);
                pushOutcome(
                  call,
                  true,
                  `Zoom camera tới ${focusGroups.length} khối`,
                  focusGroups.map((g) => g.name).slice(0, 4).join(", ")
                );
                break;
              }

              const preset = typeof args.preset === "string" ? args.preset : "iso";
              if (preset === "back" || preset === "right") {
                engine.fitView(preset, true);
              } else if (
                preset === "front" ||
                preset === "left" ||
                preset === "top" ||
                preset === "iso" ||
                preset === "fit"
              ) {
                goToCameraPreset(preset);
              } else {
                goToCameraPreset("iso");
              }

              const presetNames: Record<string, string> = {
                iso: "Phối cảnh 3D (ISO)",
                front: "Mặt trực diện (Front)",
                back: "Mặt sau (Back)",
                left: "Mặt bên trái (Left)",
                right: "Mặt bên phải (Right)",
                top: "Mặt bằng từ trên xuống (Top)",
                fit: "Vừa khung toàn bộ mô hình",
              };
              pushOutcome(
                call,
                true,
                `Đã xoay góc nhìn: ${presetNames[preset] || preset}`,
                "Camera đang chuyển góc mượt"
              );
              break;
            }

            case "select_groups": {
              if (!engine) break;
              if (args.clear === true) {
                selectedPartUuidsRef.current = [];
                setSelectedPartUuids([]);
                engine.applySelectedHighlights([]);
                pushOutcome(call, true, "Đã bỏ chọn toàn bộ khối", "Không còn khối nào đang chọn");
                break;
              }
              const targets = resolveGroupsByIds(args.groupIds);
              if (targets.length === 0) {
                pushOutcome(call, false, "Không tìm thấy khối cần chọn", "Danh sách groupId không khớp");
                break;
              }
              const uuids = Array.from(new Set(targets.flatMap((g) => g.meshUuids)));
              selectedPartUuidsRef.current = uuids;
              setSelectedPartUuids(uuids);
              setToolMode("inspect");
              const uuidSet = new Set(uuids);
              engine.applySelectedHighlights(engine.modelMeshes.filter((m) => uuidSet.has(m.uuid)));
              if (args.focus === true) {
                focusCameraOnPartUuids(uuids);
              }
              pushOutcome(
                call,
                true,
                `Đã chọn ${targets.length} khối (${uuids.length} chi tiết)`,
                targets.map((g) => g.name).slice(0, 4).join(", ")
              );
              break;
            }

            case "set_visibility": {
              if (!engine) break;
              const action = typeof args.action === "string" ? args.action : "show_all";
              if (action === "show_all") {
                applyHiddenPartUuids([]);
                pushOutcome(call, true, "Đã hiện lại toàn bộ mô hình 3D", "Tất cả chi tiết đều hiển thị");
                break;
              }
              const targets = resolveGroupsByIds(args.groupIds);
              if (targets.length === 0) {
                pushOutcome(call, false, "Không tìm thấy khối để ẩn/hiện", "Kiểm tra lại groupId");
                break;
              }
              const targetUuidSet = new Set(targets.flatMap((g) => g.meshUuids));
              if (action === "hide") {
                const next = [...hiddenPartUuidsRef.current, ...Array.from(targetUuidSet)];
                applyHiddenPartUuids(next);
                pushOutcome(
                  call,
                  true,
                  `Đã ẩn ${targets.length} khối`,
                  targets.map((g) => g.name).slice(0, 4).join(", ")
                );
              } else if (action === "show") {
                const next = hiddenPartUuidsRef.current.filter((u) => !targetUuidSet.has(u));
                applyHiddenPartUuids(next);
                pushOutcome(
                  call,
                  true,
                  `Đã hiện lại ${targets.length} khối`,
                  targets.map((g) => g.name).slice(0, 4).join(", ")
                );
              } else if (action === "isolate") {
                isolateUuids(Array.from(targetUuidSet), targets.length === 1 ? targets[0].name : `${targets.length} khối`);
                pushOutcome(
                  call,
                  true,
                  `Đã cô lập ${targets.length} khối`,
                  targets.map((g) => g.name).slice(0, 4).join(", ")
                );
              }
              break;
            }

            case "rename_groups": {
              const items = Array.isArray(args.items) ? args.items : [];
              const renameMap = new Map<string, string>();
              for (const raw of items) {
                if (
                  raw &&
                  typeof raw === "object" &&
                  typeof (raw as { groupId?: unknown }).groupId === "string" &&
                  typeof (raw as { newName?: unknown }).newName === "string"
                ) {
                  const gid = (raw as { groupId: string }).groupId;
                  const newName = (raw as { newName: string }).newName.trim();
                  if (newName) renameMap.set(gid, newName);
                }
              }

              if (renameMap.size === 0) {
                pushOutcome(call, false, "Không có tên hợp lệ để đổi", "Danh sách đổi tên rỗng");
                break;
              }

              const renamedCount = renameTargets(renameMap);

              pushOutcome(
                call,
                renamedCount > 0,
                `Đã đổi tên ${renamedCount} khối 3D`,
                Array.from(renameMap.values()).slice(0, 4).join(", ")
              );
              break;
            }

            case "assign_production_specs": {
              const items = Array.isArray(args.items) ? args.items : [];
              const nextUpdates: Record<string, ProductionSpecTag> = {};
              const appliedNames: string[] = [];
              const validGroupIds = new Set(everyGroupRef.current.map((g) => g.id));
              const groupNameById = new Map(everyGroupRef.current.map((g) => [g.id, g.name]));
              const specKeyById = new Map(everyGroupRef.current.map((g) => [g.id, specKeyOf(g)]));

              for (const raw of items) {
                if (!raw || typeof raw !== "object") continue;
                const entry = raw as Record<string, unknown>;
                const gid = typeof entry.groupId === "string" ? entry.groupId : "";
                if (!gid || !validGroupIds.has(gid)) continue;

                const preset =
                  typeof entry.presetId === "string"
                    ? allSpecPresets.find((p) => p.id === entry.presetId)
                    : undefined;

                const baseTag: ProductionSpecTag = preset
                  ? { ...preset.tag }
                  : {
                      category: "custom",
                      material: "",
                      finish: "",
                      spec: "",
                      quantity: 1,
                      unit: "cái",
                      note: "",
                    };

                const category =
                  typeof entry.category === "string"
                    ? (entry.category as ProductionSpecCategoryId)
                    : baseTag.category;

                const tag: ProductionSpecTag = {
                  category,
                  material:
                    typeof entry.material === "string" && entry.material.trim()
                      ? entry.material.trim()
                      : baseTag.material,
                  finish:
                    typeof entry.finish === "string" && entry.finish.trim()
                      ? entry.finish.trim()
                      : baseTag.finish,
                  spec:
                    typeof entry.spec === "string" && entry.spec.trim()
                      ? entry.spec.trim()
                      : baseTag.spec,
                  quantity:
                    typeof entry.quantity === "number" && entry.quantity > 0
                      ? Math.round(entry.quantity)
                      : baseTag.quantity || 1,
                  unit:
                    typeof entry.unit === "string" && entry.unit.trim()
                      ? entry.unit.trim()
                      : baseTag.unit || "cái",
                  note:
                    typeof entry.note === "string"
                      ? entry.note.trim()
                      : baseTag.note || "",
                };

                if (formatSpecSummary(tag)) {
                  nextUpdates[specKeyById.get(gid)!] = tag;
                  appliedNames.push(groupNameById.get(gid) || gid);
                }
              }

              const count = Object.keys(nextUpdates).length;
              if (count === 0) {
                pushOutcome(
                  call,
                  false,
                  "Không thể gắn quy cách",
                  "Không tìm thấy groupId hoặc nội dung quy cách hợp lệ"
                );
                break;
              }

              setSpecMap((prev) => {
                const merged = { ...prev, ...nextUpdates };
                specMapRef.current = merged;
                return merged;
              });
              setShowSpecPins(true);
              showToast(`AI đã gắn quy cách cho ${count} khối 3D`);

              pushOutcome(
                call,
                true,
                `Đã gắn quy cách cho ${count} khối`,
                appliedNames.slice(0, 4).join(", ") + (appliedNames.length > 4 ? "..." : "")
              );
              break;
            }

            case "remove_production_specs": {
              if (args.all === true) {
                specMapRef.current = {};
                setSpecMap({});
                pushOutcome(call, true, "Đã gỡ toàn bộ quy cách sản xuất", "Danh sách quy cách đã trống");
                break;
              }
              const targets = resolveGroupsByIds(args.groupIds);
              if (targets.length === 0) {
                pushOutcome(call, false, "Không tìm thấy khối để gỡ quy cách", "Danh sách rỗng");
                break;
              }
              setSpecMap((prev) => {
                const next = { ...prev };
                for (const g of targets) {
                  delete next[specKeyOf(g)];
                }
                specMapRef.current = next;
                return next;
              });
              pushOutcome(
                call,
                true,
                `Đã gỡ quy cách của ${targets.length} khối`,
                targets.map((g) => g.name).slice(0, 4).join(", ")
              );
              break;
            }

            case "create_custom_group": {
              if (!engine) break;
              const targets = resolveGroupsByIds(args.groupIds);
              if (targets.length === 0) {
                pushOutcome(call, false, "Không thể gộp nhóm mới", "Không tìm thấy khối hợp lệ để gộp");
                break;
              }
              const info = makeGroup(targets.flatMap((g) => g.meshUuids), typeof args.name === "string" ? args.name : "");
              if (!info) {
                pushOutcome(call, false, "Không thể gộp nhóm mới", "Cần từ 2 khối trở lên");
                break;
              }
              selectedPartUuidsRef.current = info.meshUuids;
              setSelectedPartUuids(info.meshUuids);
              const inGroup = new Set(info.meshUuids);
              engine.applySelectedHighlights(engine.modelMeshes.filter((m) => inGroup.has(m.uuid)));
              showToast(`AI đã gộp nhóm "${info.name}" (${info.meshCount} chi tiết)`);
              pushOutcome(
                call,
                true,
                `Đã gộp nhóm "${info.name}"`,
                `Gồm ${info.meshCount} mesh`
              );
              break;
            }

            case "ungroup_groups": {
              const targets = resolveGroupsByIds(args.groupIds);
              if (targets.length === 0) {
                pushOutcome(
                  call,
                  false,
                  "Không tìm thấy nhóm để bỏ",
                  "Hãy chọn hoặc nêu rõ tên khối cần tách"
                );
                break;
              }
              const res = handleUngroupGroups(targets.map((g) => g.id));
              if (res.ungroupedCount === 0) {
                pushOutcome(
                  call,
                  false,
                  "Không thể tách nhóm",
                  "Các khối đã chọn đều chỉ gồm 1 chi tiết đơn lẻ"
                );
              } else {
                pushOutcome(
                  call,
                  true,
                  `Đã bỏ ${res.ungroupedCount} nhóm`,
                  res.createdSubGroupsCount > 0
                    ? `${res.names.join(", ")} → tách thành ${res.createdSubGroupsCount} khối con`
                    : res.names.join(", ")
                );
              }
              break;
            }

            case "configure_viewer": {
              const changes: string[] = [];
              if (args.displayUnit === "mm" || args.displayUnit === "cm" || args.displayUnit === "m") {
                setDisplayUnit(args.displayUnit);
                changes.push(`Đơn vị: ${args.displayUnit}`);
              }
              if (args.sourceScale === "m" || args.sourceScale === "cm" || args.sourceScale === "mm") {
                setSourceScale(args.sourceScale);
                changes.push(`Tỷ lệ gốc: 1u=1${args.sourceScale}`);
              }
              if (typeof args.showGrid === "boolean") {
                setShowGrid(args.showGrid);
                changes.push(args.showGrid ? "Bật lưới sàn" : "Ẩn lưới sàn");
              }
              if (typeof args.showOverallBox === "boolean") {
                setShowOverallBox(args.showOverallBox);
                changes.push(args.showOverallBox ? "Hiện khung kích thước" : "Ẩn khung kích thước");
              }
              if (typeof args.showSpecPins === "boolean") {
                setShowSpecPins(args.showSpecPins);
                changes.push(args.showSpecPins ? "Hiện ghim quy cách" : "Ẩn ghim quy cách");
              }
              if (typeof args.darkStudio === "boolean") {
                setDarkStudio(args.darkStudio);
                changes.push(args.darkStudio ? "Nền tối Studio" : "Nền sáng Studio");
              }
              if (typeof args.selectByGroup === "boolean") {
                setSelectByGroup(args.selectByGroup);
                changes.push(args.selectByGroup ? "Chọn theo nhóm" : "Chọn Mesh lẻ");
              }
              if (
                args.toolMode === "orbit" ||
                args.toolMode === "inspect" ||
                args.toolMode === "marquee" ||
                args.toolMode === "measure" ||
                args.toolMode === "markup"
              ) {
                setToolMode(args.toolMode);
                changes.push(`Công cụ: ${args.toolMode}`);
              }
              pushOutcome(
                call,
                changes.length > 0,
                "Đã cập nhật cài đặt trình xem 3D",
                changes.join(" · ") || "Không có thay đổi"
              );
              break;
            }

            case "measure_between_groups": {
              if (!engine) break;
              if (args.clearAll === true) {
                handleClearAllMeasurements();
                pushOutcome(call, true, "Đã xóa toàn bộ đường đo", "Khung 3D đã sạch số đo");
                break;
              }
              const listA = resolveGroupsByIds([args.groupIdA]);
              const listB = resolveGroupsByIds([args.groupIdB]);
              if (listA.length === 0 || listB.length === 0) {
                pushOutcome(call, false, "Không tìm thấy 2 khối cần đo", "Kiểm tra lại ID 2 khối");
                break;
              }
              const gA = listA[0];
              const gB = listB[0];
              const pA = { x: gA.rawCenter.x, y: gA.rawCenter.y, z: gA.rawCenter.z };
              const pB = { x: gB.rawCenter.x, y: gB.rawCenter.y, z: gB.rawCenter.z };
              const dx = Math.abs(pB.x - pA.x);
              const dy = Math.abs(pB.y - pA.y);
              const dz = Math.abs(pB.z - pA.z);
              const dist = Math.hypot(dx, dy, dz);

              const newItem: MeasurementItem = {
                id: `ai-meas-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                pointA: pA,
                pointB: pB,
                rawDistance: dist,
                rawDx: dx,
                rawDy: dy,
                rawDz: dz,
              };
              const nextMeasurements = [...measurementsRef.current, newItem];
              measurementsRef.current = nextMeasurements;
              setMeasurements(nextMeasurements);
              engine.rebuildMeasurementObjects(nextMeasurements, null);
              engine.requestRender();

              const distText = formatLength(dist, sourceScale, displayUnit);
              pushOutcome(
                call,
                true,
                `Đã đo khoảng cách: ${distText}`,
                `Giữa "${gA.name}" và "${gB.name}"`,
                {
                  distance: distText,
                  dx: formatLength(dx, sourceScale, displayUnit),
                  dy: formatLength(dy, sourceScale, displayUnit),
                  dz: formatLength(dz, sourceScale, displayUnit),
                }
              );
              break;
            }

            case "capture_viewport_screenshot": {
              const act = args.action === "addToRender" ? "addToRender" : "download";
              const clean = args.cleanCapture !== false;
              captureScreenshot(act, clean);
              pushOutcome(
                call,
                true,
                act === "download"
                  ? "Đã chụp & tải ảnh 3D 2.5K (PNG)"
                  : "Đã chụp ảnh 3D thêm vào mục Ảnh Render",
                clean ? "Ảnh sạch (đã ẩn lưới & khung đo)" : "Giữ nguyên lưới & khung đo"
              );
              break;
            }

            case "create_3d_note": {
              if (!engine) break;
              const rawAnns = Array.isArray(args.annotations) ? args.annotations : [];
              const noteTitle =
                typeof args.noteTitle === "string" && args.noteTitle.trim()
                  ? args.noteTitle.trim()
                  : `Ghi chú AI ${String(savedMarkupsRef.current.length + 1).padStart(2, "0")}`;

              if (rawAnns.length === 0) {
                pushOutcome(call, false, "Không có nội dung ghi chú để tạo ghi chú 3D", "Danh sách ghi chú rỗng");
                break;
              }

              const proj = new THREE.Vector3();
              const builtItems: MarkupItem[] = [];
              const palette = ["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed"];
              const now = Date.now();

              rawAnns.slice(0, 8).forEach((raw, idx) => {
                if (!raw || typeof raw !== "object") return;
                const entry = raw as Record<string, unknown>;
                const text = typeof entry.text === "string" ? entry.text.trim() : "";
                if (!text) return;
                const color =
                  typeof entry.color === "string" && /^#[0-9a-f]{3,8}$/i.test(entry.color)
                    ? entry.color
                    : palette[idx % palette.length];

                let endX = 0.5;
                let endY = 0.5;
                const matched =
                  typeof entry.groupId === "string" ? resolveGroupsByIds([entry.groupId]) : [];
                if (matched.length > 0) {
                  const g = matched[0];
                  proj.set(g.rawCenter.x, g.rawCenter.y, g.rawCenter.z).project(engine.camera);
                  if (proj.z >= -1 && proj.z <= 1) {
                    endX = Math.max(0.12, Math.min(0.88, (proj.x + 1) * 0.5));
                    endY = Math.max(0.14, Math.min(0.84, (1 - proj.y) * 0.5));
                  }
                } else {
                  endX = 0.28 + (idx % 3) * 0.22;
                  endY = 0.32 + Math.floor(idx / 3) * 0.22;
                }

                // Place label neatly offset away from center so arrows never collide
                const goLeft = endX < 0.5;
                const startX = Math.max(
                  0.06,
                  Math.min(0.76, goLeft ? endX - 0.14 : endX + 0.1)
                );
                const startY = Math.max(
                  0.1,
                  Math.min(0.86, endY - 0.1 + (idx % 2 === 0 ? -0.04 : 0.06))
                );

                builtItems.push({
                  id: `ai-arrow-${now}-${idx}`,
                  kind: "arrow",
                  color,
                  strokeWidth: 3.5,
                  lineStyle: "solid",
                  start: { x: startX, y: startY },
                  end: { x: endX, y: endY },
                  arrowhead: true,
                });

                builtItems.push({
                  id: `ai-text-${now}-${idx}`,
                  kind: "text",
                  color,
                  strokeWidth: 2,
                  lineStyle: "solid",
                  position: { x: startX, y: Math.max(0.06, startY - 0.032) },
                  text,
                  fontSize: 18,
                  hasBackground: true,
                });
              });

              if (builtItems.length === 0) {
                pushOutcome(call, false, "Không tạo được nét ghi chú", "Nội dung ghi chú rỗng");
                break;
              }

              engine.renderer.render(engine.scene, engine.camera);
              const thumb = generateMarkupThumbnail(engine.renderer.domElement, builtItems);
              const rect = engine.renderer.domElement.getBoundingClientRect();
              const aspectRatio = rect.height > 0 ? rect.width / rect.height : 16 / 9;

              const newNote: SavedViewportMarkup = {
                id: `markup-ai-${now}-${Math.random().toString(36).slice(2, 6)}`,
                name: noteTitle,
                createdAt: now,
                updatedAt: now,
                camera: {
                  position: [
                    engine.camera.position.x,
                    engine.camera.position.y,
                    engine.camera.position.z,
                  ],
                  target: [
                    engine.controls.target.x,
                    engine.controls.target.y,
                    engine.controls.target.z,
                  ],
                  fov: engine.camera.fov,
                },
                aspectRatio,
                items: builtItems,
                visible: true,
                thumbnailDataUrl: thumb,
              };

              const nextList = [newNote, ...savedMarkupsRef.current];
              savedMarkupsRef.current = nextList;
              setSavedMarkups(nextList);
              if (modelName) persistSavedMarkups(modelName, nextList);
              setActivePassiveMarkupId(newNote.id);
              showToast(`AI đã tạo & lưu ghi chú 3D "${noteTitle}"`);

              pushOutcome(
                call,
                true,
                `Đã tạo & lưu ghi chú 3D "${noteTitle}"`,
                `Gồm ${Math.floor(builtItems.length / 2)} mũi tên ghi chú`
              );
              break;
            }

            case "export_saved_notes": {
              const fmt =
                args.format === "png" || args.format === "bvkt" ? args.format : "pdf";
              const allNotes = savedMarkupsRef.current;
              const requestedIds = Array.isArray(args.noteIds)
                ? args.noteIds.filter((v): v is string => typeof v === "string")
                : [];
              const targets =
                requestedIds.length > 0
                  ? allNotes.filter((n) => requestedIds.includes(n.id))
                  : allNotes;

              if (targets.length === 0) {
                pushOutcome(
                  call,
                  false,
                  "Chưa có ghi chú 3D nào để xuất",
                  "Hãy tạo hoặc lưu ít nhất 1 ghi chú trước"
                );
                break;
              }

              await handleBatchExportMarkups(fmt, targets);
              pushOutcome(
                call,
                true,
                `Đã xuất ${targets.length} ghi chú (${fmt.toUpperCase()})`,
                targets.map((t) => t.name).slice(0, 4).join(", ")
              );
              break;
            }

            case "open_drawings": {
              if (!engine || !overallRawSize) {
                pushOutcome(call, false, "Chưa có mô hình 3D để xuất bản vẽ", "Hãy nạp file 3D trước");
                break;
              }
              const mode = typeof args.mode === "string" ? args.mode : "preview";
              const groupsGiven = Array.isArray(args.groupIds) && args.groupIds.length > 0;
              const includeOverall = args.includeOverall !== false;
              const layout: OrthoLayoutMode =
                args.layoutMode === "separate4" ? "separate4" : "combined2x2";
              const resolvedGroups = resolveGroupsByIds(args.groupIds);
              const meshMap = new Map(engine.modelMeshes.map((m) => [m.uuid, m]));

              if (groupsGiven && resolvedGroups.length === 0) {
                pushOutcome(call, false, "Không tìm thấy khối cần xuất", "Danh sách groupId không khớp");
                break;
              }

              if (mode === "modal" || mode === "autocad") {
                openOrthoModal({
                  onlyGroupIds: resolvedGroups.length > 0 ? resolvedGroups.map((g) => g.id) : undefined,
                  tab: mode === "autocad" ? "cad" : "bvkt",
                });
                pushOutcome(
                  call,
                  true,
                  mode === "autocad" ? "Đã mở phần Bản vẽ AutoCAD" : "Đã mở hộp thoại Xuất bản vẽ",
                  mode === "autocad" ? "Bấm Dàn bản vẽ để xem, rồi tải DXF hoặc PDF" : "Bạn có thể tinh chỉnh thêm"
                );
                break;
              }

              // Build targets directly so AI execution never depends on stale modal state
              const orthoTargets: OrthoExportTargetItem[] = [];
              if (includeOverall) {
                orthoTargets.push({ id: "overall", name: "Toàn bộ gian hàng (Tổng thể)" });
              }
              const groupsForExport =
                resolvedGroups.length > 0
                  ? resolvedGroups
                  : includeOverall
                  ? []
                  : allGroupsRef.current.slice(0, 8);

              for (const g of groupsForExport) {
                const meshes = g.meshUuids
                  .map((u) => meshMap.get(u))
                  .filter((m): m is THREE.Mesh => Boolean(m));
                if (meshes.length > 0) {
                  orthoTargets.push({
                    id: g.id,
                    name: g.name,
                    targetMeshes: meshes,
                    productionSpec: innerSpecText(treeIndexRef.current.byId.get(g.id), specMapRef.current) || undefined,
                  });
                }
              }

              if (orthoTargets.length === 0) {
                pushOutcome(call, false, "Không có hạng mục hợp lệ để xuất", "Danh sách trống");
                break;
              }

              const prevSel = [...selectedPartUuidsRef.current];
              engine.clearSelectedHighlight();

              try {
                if (mode === "preview") {
                  const { overallRawSize: capOverall, capturedTargets } =
                    engine.withPlainLook(() => captureOrthoTargetsForPreview({
                      renderer: engine.renderer,
                      scene: engine.scene,
                      activeCamera: engine.camera,
                      modelRoot: engine.modelRoot,
                      allModelMeshes: engine.modelMeshes,
                      helperObjectsToHide: [
                        engine.gridHelper,
                        engine.edgeGroup,
                        engine.overallBoxGroup,
                        engine.selectedBoxGroup,
                        engine.openBoxGroup,
                        engine.measureGroup,
                        engine.previewGroup,
                        engine.contactShadowMesh,
                      ],
                      targets: orthoTargets,
                    }));

                  const specById = new Map(orthoTargets.map((t) => [t.id, t.productionSpec || ""]));
                  const initialItems: EditableBvktTargetItem[] = capturedTargets.map((ct, idx) => ({
                    id: ct.id,
                    enabled: true,
                    sheetCode: `KT-${String(idx + 1).padStart(2, "0")}`,
                    itemName: ct.defaultName,
                    productionSpec: specById.get(ct.id) || "",
                    showSpecStrip: Boolean(specById.get(ct.id)),
                    overrideW: "",
                    overrideH: "",
                    overrideD: "",
                    visibleViews: { top: true, front: true, left: true, right: true },
                  }));

                  setBvktPreviewSession({
                    overallRawSize: capOverall,
                    capturedTargets,
                    initialItems,
                    initialSettings: {
                      projectTitle: modelName || "Booth 3D",
                      displayUnit,
                      layoutMode: layout,
                      includeCover: true,
                      showGrid: true,
                      showDimensions: true,
                      dimFontScale: "md",
                      coverFooterNote: "",
                    },
                  });
                  pushOutcome(
                    call,
                    true,
                    `Đã mở Xem trước & Chỉnh sửa BVKT (${capturedTargets.length} hạng mục)`,
                    `Bố cục ${layout === "combined2x2" ? "2×2" : "4 trang riêng"}`
                  );
                } else if (mode === "export_pdf" || mode === "add_to_bvkt") {
                  const batch = engine.withPlainLook(() => generateOrthoBatchSheets({
                    renderer: engine.renderer,
                    scene: engine.scene,
                    activeCamera: engine.camera,
                    modelRoot: engine.modelRoot,
                    allModelMeshes: engine.modelMeshes,
                    helperObjectsToHide: [
                      engine.gridHelper,
                      engine.edgeGroup,
                      engine.overallBoxGroup,
                      engine.selectedBoxGroup,
                      engine.openBoxGroup,
                      engine.measureGroup,
                      engine.previewGroup,
                      engine.contactShadowMesh,
                    ],
                    modelName: modelName || "Booth_3D",
                    sourceScale,
                    displayUnit,
                    targets: orthoTargets,
                    layoutMode: layout,
                    includeSummaryCover: true,
                  }));

                  if (mode === "export_pdf") {
                    const pageCount = exportOrthoBatchToPdf(batch, modelName || "Booth_3D");
                    showToast(`AI đã xuất PDF BVKT (${pageCount} trang)`);
                    pushOutcome(
                      call,
                      true,
                      `Đã xuất file PDF BVKT (${pageCount} trang)`,
                      `Gồm ${orthoTargets.length} hạng mục`
                    );
                  } else if (onAddTechDrawings) {
                    const drawings = batch.sheets.map((s) => ({
                      dataUrl: s.dataUrl,
                      title: s.title,
                    }));
                    onAddTechDrawings(drawings);
                    showToast(`AI đã chèn ${drawings.length} bản vẽ vào mục BVKT`);
                    pushOutcome(
                      call,
                      true,
                      `Đã chèn ${drawings.length} bản vẽ vào Hồ sơ BVKT`,
                      `Gồm ${orthoTargets.length} hạng mục`
                    );
                  } else {
                    pushOutcome(call, false, "Không thể chèn vào BVKT", "Tính năng chèn chưa khả dụng");
                  }
                }
              } finally {
                if (prevSel.length > 0) {
                  const selSet = new Set(prevSel);
                  engine.applySelectedHighlights(
                    engine.modelMeshes.filter((m) => selSet.has(m.uuid))
                  );
                }
              }
              break;
            }

            case "sync_specs_to_bom": {
              handleSyncAllSpecsToBom();
              const count = Object.keys(specMapRef.current).length;
              pushOutcome(
                call,
                count > 0,
                count > 0 ? `Đã đồng bộ ${count} quy cách sang bảng BOM` : "Chưa có quy cách để đồng bộ",
                count > 0 ? "Kiểm tra trong bảng BOM của Hồ sơ sản xuất" : "Hãy gắn quy cách cho khối trước"
              );
              break;
            }

            case "open_panel": {
              const panel = typeof args.panel === "string" ? args.panel : "";
              const open = args.open !== false;
              if (panel === "parts") {
                setShowPartsDrawer(open);
                pushOutcome(call, true, open ? "Đã mở danh sách khối 3D" : "Đã đóng danh sách khối 3D", "");
              } else if (panel === "notes") {
                setShowMarkupsDrawer(open);
                pushOutcome(call, true, open ? "Đã mở danh sách ghi chú 3D" : "Đã đóng danh sách ghi chú 3D", "");
              } else if (panel === "measurements") {
                setShowMeasureList(open);
                pushOutcome(call, true, open ? "Đã mở bảng số đo" : "Đã đóng bảng số đo", "");
              } else if (panel === "spec_editor") {
                if (open) {
                  openSpecEditorForSelection();
                  pushOutcome(call, true, "Đã mở khung sửa quy cách", "Cho khối đang chọn");
                } else {
                  setSpecEditorTarget(null);
                  pushOutcome(call, true, "Đã đóng khung sửa quy cách", "");
                }
              } else {
                pushOutcome(call, false, "Không nhận diện được bảng cần mở", panel);
              }
              break;
            }

            default:
              pushOutcome(call, false, `Lệnh chưa được hỗ trợ (${call.name})`, "");
          }
        } catch (err) {
          pushOutcome(
            call,
            false,
            `Lỗi khi thực thi (${call.name})`,
            err instanceof Error ? err.message : "Đã xảy ra lỗi"
          );
        }
      }

      return { results, logs };
    },
    [
      allSpecPresets,
      applyHiddenPartUuids,
      captureScreenshot,
      displayUnit,
      focusCameraOnPartUuids,
      goToCameraPreset,
      handleBatchExportMarkups,
      handleClearAllMeasurements,
      handleSyncAllSpecsToBom,
      handleUngroupGroups,
      makeGroup,
      renameTargets,
      modelName,
      onAddTechDrawings,
      openOrthoModal,
      openSpecEditorForSelection,
      overallRawSize,
      showToast,
      sourceScale,
    ]
  );

  // Cổng MCP: cho Agent (Claude, Codex, Cursor...) dùng chung bộ lệnh với Trợ lý AI.
  // Đăng ký một lần, đọc hàm mới nhất qua ref để thứ tự các màn 3D không bị xáo.
  const mcpKey = useId();
  const { enabled: mcpEnabled } = useMcpLink();
  const mcpSceneRef = useRef<McpScene | null>(null);
  mcpSceneRef.current = {
    getContext: () => getAiSceneContext(Number.POSITIVE_INFINITY),
    capture: () => {
      engineRef.current?.finishCameraTransition();
      return captureViewportForAi();
    },
    execute: executeAiFunctionCalls,
    reveal: () => {
      if (!isActive) onRequestActivate?.();
    },
    notify: showToast,
  };
  useEffect(
    () =>
      registerMcpScene(mcpKey, {
        getContext: () => mcpSceneRef.current!.getContext(),
        capture: () => mcpSceneRef.current!.capture(),
        execute: (calls) => mcpSceneRef.current!.execute(calls),
        reveal: () => mcpSceneRef.current!.reveal(),
        notify: (m) => mcpSceneRef.current!.notify(m),
      }),
    [mcpKey]
  );
  useEffect(() => {
    if (isActive) touchMcpScene(mcpKey);
  }, [isActive, mcpKey]);

  // Drag & drop handlers
  // Mở file khác đè lên file đang làm: quy cách không được lưu lại nên phải hỏi trước
  const replaceModel = useCallback(
    (files: FileList) => {
      if (confirmDropSpecs(taggedSpecCount)) loadFiles(files);
    },
    [loadFiles, taggedSpecCount]
  );

  const handleDropFiles = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDraggingFile(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        replaceModel(e.dataTransfer.files);
      }
    },
    [replaceModel]
  );

  const selectionName =
    selectionMatchesExactGroups && selectedCompleteGroups.length === 1
      ? selectedCompleteGroups[0].name
      : selectedParts.length === 1
      ? selectedParts[0].name
      : `${selectionMatchesExactGroups ? selectedCompleteGroups.length : selectedParts.length} khối đang chọn`;
  const selectionLayer = layerNames.length > 0 && selectedParts.length > 0 && selectedParts.every((p) => p.layer === selectedParts[0].layer) ? selectedParts[0].layer : undefined;
  const isolateSelection = () => isolateUuids(selectedPartUuids, selectionName);
  undoRef.current = () => stepHistory(true);
  redoRef.current = () => stepHistory(false);
  const selectedContainers = selectedNodes.filter((n) => n.children);
  const canGroup = selectedNodes.length >= 2;
  const canMoveOut = selectedNodes.some((n) => treeIndex.parent.get(n.id));
  /** Đang chọn đúng một nhóm và vài khối khác: thêm được các khối đó vào nhóm */
  const joinTarget = selectedContainers.length === 1 && selectedNodes.length >= 2 ? selectedContainers[0] : null;
  const ungroupSelection = (deep = false) => handleUngroupGroups(selectedContainers.map((n) => n.id), deep);
  groupRef.current = () => handleGroupSelection();
  ungroupRef.current = () => {
    if (selectedContainers.length > 0) ungroupSelection();
    else showToast(selectedNodes.length > 0 ? "Khối này chỉ có 1 chi tiết, không tách nhỏ hơn được" : "Chọn một nhóm trước rồi mới tách");
  };
  /** Đường đi tới nhóm đang mở, từ ngoài vào trong */
  const openNode = openGroupId ? treeIndex.byId.get(openGroupId) : undefined;
  const openPath = openNode ? [...pathOf(treeIndex, openNode.id), openNode] : [];
  toggleIsolateRef.current = () => {
    const same = isolated && selectedPartUuids.length === isolated.uuids.length && selectedPartUuids.every((u) => isolated.uuids.includes(u));
    if (isolated && (same || selectedPartUuids.length === 0)) leaveIsolation();
    else if (selectedPartUuids.length > 0) isolateSelection();
    else showToast("Hãy chọn một khối trước, rồi bấm I để chỉ hiện khối đó");
  };
  const selectUuidsFromList = (uuids: string[]) => {
    selectedPartUuidsRef.current = uuids;
    setSelectedPartUuids(uuids);
    engineRef.current?.applySelectedHighlights(engineRef.current.modelMeshes.filter((m) => uuids.includes(m.uuid)));
  };
  /** So theo khối chứ không theo tên: nhóm con có thể trùng tên với nhóm chứa nó */
  const isolatedUuids = new Set(isolated?.uuids);
  const isIsolated = (uuids: string[]) => isolatedUuids.size === uuids.length && uuids.every((u) => isolatedUuids.has(u));
  const isolateFromList = (uuids: string[], name: string) => {
    if (isIsolated(uuids)) leaveIsolation();
    else isolateUuids(uuids, name);
  };
  /** Trước khi chỉ hiện một khối, đã có khối nào đang ẩn sẵn chưa. Chưa có thì "quay lại" và "hiện tất cả" là một. */
  const hiddenBefore = Boolean(isolated && (isolated.back.manual.length > 0 || isolated.back.view !== "all"));
  const showEverything = () => {
    const camera = isolated?.back.camera;
    applyHiddenPartUuids([]);
    const engine = engineRef.current;
    if (camera && engine && camera.fov === engine.camera.fov) engine.startCameraTransition(camera.position, camera.target);
  };
  const hideSelection = () => {
    applyHiddenPartUuids([...hiddenPartUuidsRef.current, ...selectedPartUuids]);
    selectedPartUuidsRef.current = [];
    setSelectedPartUuids([]);
    engineRef.current?.applySelectedHighlights([]);
  };
  const changeDisplay = (mode: DisplayMode) => {
    setDisplayMode(mode);
    const engine = engineRef.current;
    if (!engine) return;
    // Khối đang chọn được tô bằng bản sao vật liệu nên phải tô lại sau khi đổi kiểu
    engine.clearSelectedHighlight();
    engine.setDisplayMode(mode);
    engine.applySelectedHighlights(engine.modelMeshes.filter((m) => selectedPartUuidSet.has(m.uuid)));
  };
  const changeParallel = (on: boolean) => {
    setParallelView(on);
    engineRef.current?.setFov(on ? FOV_PARALLEL : FOV_PERSPECTIVE);
  };
  /** File OBJ, STL không ghi trục đứng nên có khi mô hình nằm ngang. Xoay 90 độ rồi tính lại kích thước. */
  const standUp = () => {
    const engine = engineRef.current;
    const model = engine?.modelRoot.children[0];
    if (!engine || !model || !confirmDropSpecs(taggedSpecCount)) return;
    // Trả khối đang tắt về đúng trạng thái trước khi tính lại
    engine.clearSelectedHighlight();
    detachProxyRef.current?.();
    detachProxyRef.current = null;
    engine.look?.apply("shaded", false);
    const turned = new THREE.Group();
    turned.name = "Scene";
    turned.userData = { ...model.userData };
    turned.rotation.x = -Math.PI / 2;
    model.name = "Scene";
    model.position.set(0, 0, 0);
    turned.add(model);
    mountLoadedObject(turned, modelName);
    showToast("Đã xoay mô hình 90 độ. Bấm lần nữa nếu vẫn chưa đứng đúng chiều");
  };
  const layerRows = layerNames.map((name) => {
    const own = parts.filter((p) => (p.layer ?? "") === name);
    return { name, uuids: own.map((p) => p.uuid) };
  });
  const viewMenuItems: ViewportMenuItem[] = [
    { heading: "Góc nhìn khác" },
    { label: "Sau", onSelect: () => goToCameraPreset("back") },
    { label: "Phải", onSelect: () => goToCameraPreset("right") },
    { label: "Dưới", onSelect: () => goToCameraPreset("bottom") },
    "line",
    { heading: "Phép chiếu" },
    { label: "Phối cảnh", hint: "Như mắt nhìn, vật xa thì nhỏ", checked: !parallelView, onSelect: () => changeParallel(false) },
    { label: "Song song", hint: "Vật xa vật gần bằng cỡ nhau, như bản vẽ", checked: parallelView, onSelect: () => changeParallel(true) },
    "line",
    { heading: "Kiểu hiển thị" },
    ...DISPLAY_MODES.map((m) => ({ label: m.label, hint: m.hint, checked: displayMode === m.id, onSelect: () => changeDisplay(m.id) })),
  ];
  const objectMenuItems: ViewportMenuItem[] = [
    ...(selectedPartUuids.length > 0
      ? ([
          { label: "Chỉ hiện khối này", shortcut: "I", icon: <ScanEye />, onSelect: isolateSelection },
          { label: "Ẩn khối này", icon: <EyeOff />, onSelect: hideSelection },
          { label: "Tới gần", shortcut: "F", icon: <Crosshair />, onSelect: () => focusCameraOnPartUuids(selectedPartUuids) },
          "line",
          ...(canGroup ? [{ label: "Gộp nhóm (Group)", shortcut: "Ctrl+G", icon: <Group />, onSelect: () => handleGroupSelection() }] : []),
          ...(joinTarget ? [{ label: `Thêm vào "${joinTarget.name}"`, icon: <FolderPlus />, onSelect: () => handleMoveInto(joinTarget.id) }] : []),
          ...(selectedContainers.length > 0 ? [{ label: "Tách nhóm (Ungroup)", shortcut: "Ctrl+Shift+G", icon: <Ungroup />, onSelect: () => void ungroupSelection() }] : []),
          ...(selectedContainers.some((n) => n.children!.some((c) => c.children)) ? [{ label: "Tách hết thành chi tiết", icon: <Ungroup />, onSelect: () => void ungroupSelection(true) }] : []),
          ...(selectedContainers.length === 1 && selectedNodes.length === 1 ? [{ label: "Mở vào trong nhóm", icon: <LogIn />, onSelect: () => enterGroup(selectedContainers[0].id) }] : []),
          ...(canMoveOut ? [{ label: "Đưa ra khỏi nhóm", icon: <LogOut />, onSelect: handleMoveOut }] : []),
          ...(canGroup || selectedContainers.length > 0 || canMoveOut ? ["line"] : []),
          { label: "Gắn quy cách sản xuất", icon: <Tag />, onSelect: openSpecEditorForSelection },
          {
            label: "Bản vẽ AutoCAD khối này",
            icon: <DraftingCompass />,
            onSelect: () =>
              openOrthoModal(selectionMatchesExactGroups ? { onlyGroupIds: selectedCompleteGroups.map((g) => g.id), tab: "cad" } : { onlyPartUuids: selectedPartUuids, tab: "cad" }),
          },
          "line",
        ] as ViewportMenuItem[])
      : []),
    ...(isolated ? [{ label: "Quay lại như cũ", shortcut: "I", icon: <Undo2 />, onSelect: leaveIsolation }] : []),
    ...(hiddenPartUuids.length > 0 ? [{ label: "Hiện lại tất cả", icon: <Eye />, onSelect: showEverything }] : []),
    { label: "Hoàn tác", shortcut: "Ctrl+Z", icon: <RotateCcw />, onSelect: () => stepHistory(true) },
    { label: "Vừa khung cả mô hình", shortcut: "0", icon: <LayoutGrid />, onSelect: () => goToCameraPreset("fit") },
  ];

  if (!isOpen) return null;

  const surfaceCls = "bg-surface border-line text-ink";
  const mutedTextCls = "text-ink-muted";

  const hasModel = Boolean(overallRawSize);
  const inOutliner = (name: string, isTagged: boolean) =>
    (!outlinerSearch.trim() || name.toLowerCase().includes(outlinerSearch.trim().toLowerCase())) &&
    (specView === "all" || (specView === "tagged") === isTagged);
  const query = outlinerSearch.trim().toLowerCase();
  const inSpecView = (info: ModelGroupInfo) => specView === "all" || (specView === "tagged") === info.meshUuids.every((u) => taggedUuidSet.has(u));
  /** Các dòng của danh sách nhóm: xem dạng cây, còn đang tìm thì liệt kê mọi khối trúng tên dù nằm sâu */
  const outlinerRows: { node: GroupNode; info: ModelGroupInfo; depth: number; inside?: string }[] = [];
  if (rightInspectorTab === "outliner" && partsDrawerTab === "group") {
    if (query) {
      for (const node of treeIndex.byId.values()) {
        const info = readNode(node);
        const inside = treeIndex.parent.get(node.id) ? pathOf(treeIndex, node.id).map((p) => p.name).join(" › ") : undefined;
        if (info.name.toLowerCase().includes(query) && inSpecView(info)) outlinerRows.push({ node, info, depth: 0, inside });
      }
    } else {
      const walk = (list: GroupNode[], depth: number) => {
        for (const node of list) {
          const info = readNode(node);
          if (!inSpecView(info)) continue;
          outlinerRows.push({ node, info, depth });
          if (node.children && expandedIds.has(node.id)) walk(node.children, depth + 1);
        }
      };
      walk(groupTree, 0);
    }
  }
  /** Dải nút Gộp / Tách ở đáy danh sách. Màn hình nhỏ thì nó thay chỗ bộ lọc quy cách để danh sách còn đủ cao */
  const listActions = partsDrawerTab === "group" && !showMeasureList && !showMarkupsDrawer && (canGroup || selectedContainers.length > 0 || canMoveOut);
  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  /** Chọn từ danh sách thì cũng mở đúng nhóm đang chứa khối đó, để bấm tiếp trên hình là chọn được món bên cạnh */
  const pickRow = (node: GroupNode, additive: boolean) => {
    handleSelectGroupFromList(readNode(node), false, additive);
    if (!additive) setOpenGroupId(treeIndex.parent.get(node.id) ?? null);
  };
  const selectionHasSpec =
    selectionMatchesExactGroups && selectedCompleteGroups.length > 0
      ? selectedCompleteGroups.every((g) => formatSpecSummary(getGroupSpec(g)))
      : selectedParts.length > 0 && selectedParts.every((p) => formatSpecSummary(getPartSpec(p.uuid)));
  const toolItem3d = (id: ToolMode, label: string, shortcut?: string) => ({
    label,
    shortcut,
    checked: toolMode === id,
    disabled: !hasModel,
    onSelect: () => setToolMode(id),
  });
  const studioMenus: MenuDef[] = [
    {
      id: "file",
      label: "File",
      items: [
        { label: hasModel ? "Mở file 3D khác…" : "Mở file 3D…", shortcut: "Ctrl+Shift+O", onSelect: () => fileInputRef.current?.click() },
        { type: "separator" },
        { label: "Chụp ảnh khung nhìn (tải về)", disabled: !hasModel, onSelect: () => captureScreenshot("download") },
        { type: "separator" },
        { label: "Xuất bản vẽ kỹ thuật A4…", disabled: !hasModel, onSelect: () => openOrthoModal({ tab: "bvkt" }) },
        { label: "Bản vẽ AutoCAD (DXF / PDF)…", disabled: !hasModel, onSelect: () => openOrthoModal({ tab: "cad" }) },
        { type: "separator" },
        { label: "Về trang chủ", onSelect: onClose },
      ],
    },
    {
      id: "edit",
      label: "Sửa",
      items: [
        { label: "Hoàn tác", shortcut: "Ctrl+Z", disabled: !hasModel, onSelect: () => stepHistory(true) },
        { label: "Làm lại", shortcut: "Ctrl+Y", disabled: !hasModel, onSelect: () => stepHistory(false) },
        { type: "separator" },
        { label: "Gộp nhóm (Group)", shortcut: "Ctrl+G", disabled: !canGroup, onSelect: () => handleGroupSelection() },
        { label: "Tách nhóm (Ungroup)", shortcut: "Ctrl+Shift+G", disabled: selectedContainers.length === 0, onSelect: () => void ungroupSelection() },
        { label: "Tách hết thành chi tiết", disabled: selectedContainers.length === 0, onSelect: () => void ungroupSelection(true) },
        { label: "Đưa ra khỏi nhóm", disabled: !canMoveOut, onSelect: handleMoveOut },
        { type: "separator" },
        { label: "Chỉ hiện khối đang chọn", shortcut: "I", disabled: selectedPartUuids.length === 0, onSelect: isolateSelection },
        { label: "Quay lại như trước khi chỉ hiện", disabled: !isolated, onSelect: leaveIsolation },
        { label: "Hiện lại tất cả", disabled: hiddenPartUuids.length === 0, onSelect: showEverything },
        { type: "separator" },
        { label: "Mô hình bị nằm? Xoay cho đứng", disabled: !hasModel, onSelect: standUp },
        { type: "separator" },
        { label: "Xoá mọi phép đo", disabled: measurements.length === 0, danger: true, onSelect: handleClearAllMeasurements },
      ],
    },
    {
      id: "view",
      label: "Xem",
      items: [
        { type: "label", label: "Góc nhìn" },
        { label: "Phối cảnh 3D", disabled: !hasModel, onSelect: () => goToCameraPreset("iso") },
        { label: "Mặt trước", disabled: !hasModel, onSelect: () => goToCameraPreset("front") },
        { label: "Mặt sau", disabled: !hasModel, onSelect: () => goToCameraPreset("back") },
        { label: "Mặt trái", disabled: !hasModel, onSelect: () => goToCameraPreset("left") },
        { label: "Mặt phải", disabled: !hasModel, onSelect: () => goToCameraPreset("right") },
        { label: "Mặt trên", disabled: !hasModel, onSelect: () => goToCameraPreset("top") },
        { label: "Mặt dưới", disabled: !hasModel, onSelect: () => goToCameraPreset("bottom") },
        { label: "Vừa khung", shortcut: "0", disabled: !hasModel, onSelect: () => goToCameraPreset("fit") },
        { label: "Chiếu song song", checked: parallelView, disabled: !hasModel, onSelect: () => changeParallel(!parallelView) },
        { type: "separator" },
        { type: "label", label: "Kiểu hiển thị" },
        ...DISPLAY_MODES.map((m) => ({ label: m.label, checked: displayMode === m.id, disabled: !hasModel, onSelect: () => changeDisplay(m.id) })),
        { type: "separator" },
        { type: "label", label: "Đơn vị hiển thị" },
        ...(["mm", "cm", "m"] as DisplayUnit[]).map((u) => ({
          label: u === "mm" ? "Milimét (mm)" : u === "cm" ? "Xentimét (cm)" : "Mét (m)",
          checked: displayUnit === u,
          onSelect: () => setDisplayUnit(u),
        })),
        { type: "separator" },
        { type: "label", label: "Khối đã gắn quy cách" },
        ...SPEC_VIEW_OPTIONS.map((o) => ({
          label: o.menu,
          checked: specView === o.id,
          disabled: !hasModel || (o.id !== "all" && taggedUuidSet.size === 0),
          onSelect: () => setSpecView(o.id),
        })),
        { type: "separator" },
        { label: "Lưới nền", checked: showGrid, onSelect: () => setShowGrid((v) => !v) },
        { label: "Hộp bao tổng thể", checked: showOverallBox, disabled: !hasModel, onSelect: () => setShowOverallBox((v) => !v) },
        { label: "Ẩn thanh công cụ", shortcut: "H", checked: dockCollapsed, disabled: !hasModel, onSelect: () => setDockCollapsed((v) => !v) },
      ],
    },
    {
      id: "tools",
      label: "Công cụ",
      items: [
        toolItem3d("orbit", "Xoay mô hình"),
        toolItem3d("inspect", "Chọn khối", "V"),
        toolItem3d("marquee", "Quét chọn nhiều khối", "Q"),
        toolItem3d("measure", "Đo 2 điểm", "R"),
        { label: "Vẽ ghi chú 3D", shortcut: "M", checked: toolMode === "markup", disabled: !hasModel, onSelect: startNewMarkupSession },
        { type: "separator" },
        { label: "Trợ lý AI 3D", checked: showAiChat, onSelect: () => setShowAiChat((v) => !v) },
        { label: "Kết nối AI (MCP)…", checked: mcpEnabled, disabled: !onOpenConnectAgent, onSelect: () => onOpenConnectAgent?.() },
      ],
    },
    {
      id: "window",
      label: "Cửa sổ",
      items: [
        { label: "Danh sách chi tiết", checked: showPartsDrawer, disabled: !hasModel, onSelect: () => setShowPartsDrawer((v) => !v) },
        { label: "Danh sách phép đo", checked: showMeasureList, disabled: !hasModel, onSelect: () => setShowMeasureList((v) => !v) },
        { label: "Ghi chú đã lưu", checked: showMarkupsDrawer, disabled: !hasModel, onSelect: () => setShowMarkupsDrawer((v) => !v) },
      ],
    },
    {
      id: "help",
      label: "Trợ giúp",
      items: [
        { label: "Phím tắt", shortcut: "?", onSelect: () => setShowShortcutsDialog(true) },
        { label: "Mẹo chỉnh tỷ lệ 3D", onSelect: () => setShowShortcutsHelp(true) },
      ],
    },
  ];
  const studioTabs: DocTab[] = [
    { id: "home", label: "Trang chủ", kind: "home", onSelect: onClose },
    { id: "doc", label: modelName || "Không gian 3D", kind: "3d", active: true, onClose },
  ];
  const subtleBgCls = "bg-surface-subtle text-ink-secondary";
  const dividerCls = "bg-line";

  /** Khối chưa gắn quy cách đầu tiên, để làm lần lượt mà không phải tìm */
  const nextUntaggedGroup = allGroups.find((g) => !taggedGroupIdSet.has(g.id)) ?? null;

  /** Ba nút đầu ra. Màn hình rộng nằm ở thanh trên, màn hình hẹp nằm ở dải dưới cùng. */
  const exportButtons = (
    <>
      <div ref={captureMenuRef} className="relative max-lg:order-last">
        <button
          type="button"
          aria-expanded={showCaptureMenu}
          onClick={() => {
            setShowCaptureMenu((v) => !v);
            setShowOrthoModal(false);
          }}
          className="btn btn-bare max-xl:w-[34px] max-xl:px-0 max-lg:w-[42px]"
          title="Chụp ảnh góc nhìn 3D hiện tại"
          aria-label="Chụp ảnh góc nhìn hiện tại"
        >
          <Camera />
          <span className="max-xl:sr-only">Chụp ảnh</span>
        </button>
        {showCaptureMenu && (
          <div className={`absolute top-full max-lg:top-auto max-lg:bottom-full right-0 mt-2 max-lg:mb-2 z-50 w-72 rounded-[10px] border p-1.5 shadow-modal ${surfaceCls}`}>
            {(
              [
                [false, "Ảnh như đang thấy", "Có lưới sàn, đường đo, nhãn"],
                [true, "Ảnh sạch", "Chỉ có mô hình"],
              ] as const
            ).map(([clean, title, hint]) => (
              <button
                key={title}
                type="button"
                onClick={() => captureScreenshot("download", clean)}
                className="w-full flex items-center gap-3 px-3 py-2 max-lg:min-h-12 rounded-md text-left hover:bg-surface-hover transition-tactile"
              >
                <Download className="w-4 h-4 text-ink-muted shrink-0" />
                <span>
                  <span className="block text-[13.5px] font-semibold text-ink">{title}</span>
                  <span className="block text-xs text-ink-muted">{hint}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => openOrthoModal({ tab: "cad" })}
        className="btn btn-line max-[380px]:!px-2.5"
        title="Dàn bộ bản vẽ kỹ thuật có khung tên, kích thước, mặt cắt. Tải DXF cho AutoCAD hoặc PDF"
      >
        <DraftingCompass />
        <span><span className="max-sm:hidden">Bản vẽ </span>AutoCAD</span>
      </button>
      <button
        type="button"
        onClick={() => openOrthoModal({ tab: "bvkt" })}
        className="btn btn-main max-[380px]:!px-2.5"
        title="Xuất bản vẽ kỹ thuật 4 mặt chiếu, khổ A4 (PDF, PNG)"
      >
        <LayoutGrid />
        Xuất BVKT
      </button>
    </>
  );

  return (
    <div
      className={`fixed inset-0 z-[90] flex flex-col overflow-hidden select-none bg-canvas text-ink ${
        darkStudio ? "studio-dark" : ""
      } ${!isActive ? "hidden" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Trình xem và đo kích thước 3D"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={handleDropFiles}
    >
      {/* Hidden file input supporting SketchUp (.skp/.spk), .glb, .gltf, and companion .bin/textures */}
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_3D_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            replaceModel(e.target.files);
            e.target.value = "";
          }
        }}
      />

      {/* Top App Menu Bar + Slim 3D Context Bar */}
      <AppMenuBar
        menus={studioMenus}
        tabs={sharedTabs || studioTabs}
        darkStudio={darkStudio}
        onToggleTheme={toggleDarkStudio}
        onLogoClick={onClose}
      />
      <ShortcutsDialog only3D open={showShortcutsDialog} onClose={() => setShowShortcutsDialog(false)} />

      {/* Thanh điều khiển 3D: tên mô hình + kích thước tổng, đơn vị, tỷ lệ gốc, Trợ lý AI */}
      <header
        className={`relative z-40 flex items-center justify-between gap-3 px-4 max-sm:px-3 h-[52px] shrink-0 border-b ${surfaceCls}`}
      >
        <div className="min-w-0 shrink">
          <div className="truncate max-w-[220px] xl:max-w-[340px] max-sm:max-w-[190px] text-[14.5px] leading-tight font-semibold text-ink" title={modelName}>
            {modelName || "Không gian 3D"}
          </div>
          {overallRawSize && (
            <button
              type="button"
              onClick={() => handleCopy(formatWxHxD(overallRawSize, sourceScale, displayUnit, true), "overall")}
              className="group mt-0.5 max-lg:-mt-2 max-lg:-mb-2.5 max-lg:min-h-9 flex items-center gap-1.5 text-xs leading-tight text-ink-secondary hover:text-accent tabular-nums whitespace-nowrap transition-tactile"
              aria-label="Sao chép kích thước tổng thể"
              title="Bấm để chép kích thước cả mô hình"
            >
              <span>{formatWxHxD(overallRawSize, sourceScale, displayUnit)}</span>
              {copiedKey === "overall" ? (
                <Check className="w-3.5 h-3.5 text-success" />
              ) : (
                <Copy className="w-3.5 h-3.5 max-[400px]:hidden text-ink-muted group-hover:text-accent" />
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="seg" role="group" aria-label="Đơn vị hiển thị">
            {(["mm", "cm", "m"] as DisplayUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setDisplayUnit(u)}
                aria-pressed={displayUnit === u}
                className={displayUnit === u ? PICKED : ""}
              >
                {u}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setShowShortcutsHelp(false);
              setShowAiChat((prev) => !prev);
            }}
            className={`btn ${showAiChat ? "bg-accent-soft text-ink border-accent-border" : "btn-bare"} max-xl:w-[34px] max-xl:px-0 max-lg:w-[42px]`}
            aria-label="Trợ lý AI"
            aria-pressed={showAiChat}
            title="Trợ lý AI: ra lệnh bằng chữ cho mô hình đang mở"
          >
            <Sparkles />
            <span className="max-xl:sr-only">Trợ lý AI</span>
          </button>

          <div ref={helpRef} className="relative max-sm:hidden">
            <button
              type="button"
              onClick={() => {
                setShowAiChat(false);
                setShowShortcutsHelp((v) => !v);
              }}
              className={`btn btn-icon ${showShortcutsHelp ? "bg-accent-soft text-ink border-accent-border" : "btn-bare"}`}
              title="Phím tắt & hướng dẫn hiệu chỉnh tỷ lệ 3D"
              aria-label="Phím tắt và hướng dẫn 3D"
              aria-expanded={showShortcutsHelp}
            >
              <HelpCircle />
            </button>
            {showShortcutsHelp && (
              <div
                role="dialog"
                aria-label="Phím tắt và hướng dẫn 3D"
                className="fixed sm:absolute right-4 sm:right-0 top-[100px] sm:top-full sm:mt-2 w-[330px] max-w-[calc(100vw-32px)] rounded-[10px] border border-line bg-surface text-ink shadow-modal p-4 z-50 text-xs space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-line">
                  <span className="font-heading font-bold text-sm">Cách dùng 3D</span>
                  <button
                    type="button"
                    onClick={() => setShowShortcutsHelp(false)}
                    aria-label="Đóng hướng dẫn phím tắt"
                    className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-surface-subtle transition-tactile"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <ul className="space-y-1.5 text-ink-secondary">
                  {(compactScreen
                    ? [
                        ["Xoay mô hình", "1 ngón"],
                        ["Phóng to / thu nhỏ, dời hình", "2 ngón"],
                      ]
                    : [
                        ["Xoay mô hình", "Kéo chuột trái"],
                        ["Dời hình", "Kéo chuột phải"],
                        ["Phóng to / thu nhỏ", "Lăn chuột"],
                      ]
                  ).map(([what, how]) => (
                    <li key={what} className="flex items-center justify-between gap-2">
                      <span>{what}</span>
                      <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle text-xs text-ink">{how}</kbd>
                    </li>
                  ))}
                  <li className="flex items-center justify-between gap-2">
                    <span>Ẩn / hiện bảng Thuộc tính</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">H</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Chọn / Quét / Đo</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">V / Q / R</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Vừa khung</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">0</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Bật / tắt vẽ ghi chú</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">M</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Chọn nhiều khối / khóa góc 45°</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">Shift</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Gộp nhóm / tách nhóm</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">Ctrl G / Ctrl Shift G</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Bỏ bớt khối khi quét chọn</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">Alt</kbd>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Bỏ chọn / đóng bảng / về Xoay</span>
                    <kbd className="px-1.5 py-0.5 rounded border border-line bg-surface-subtle tabular-nums text-xs text-ink">Esc</kbd>
                  </li>
                </ul>
                <p className="pt-2 border-t border-line text-ink-muted leading-relaxed">
                  <strong className="text-ink">Kích thước sai 10, 100 hay 1000 lần?</strong> File không ghi rõ đơn vị. Chọn lại đơn vị lúc vẽ ở ô <strong className="text-ink">File vẽ theo</strong> trong bảng Thuộc tính.
                </p>
              </div>
            )}
          </div>

          {hasModel && !compactScreen && toolMode !== "markup" && (
            <div className="flex items-center gap-2 pl-3 ml-1 border-l border-line">{exportButtons}</div>
          )}
        </div>
      </header>

      {/* Main 3-Zone Studio Body: Left Tool Rail | Open 3D Viewport | Right Docked Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* 1. Left Slim Tool Rail (Icon + Short Label) */}
        {overallRawSize && toolMode !== "markup" && (
          <nav
            aria-label="Công cụ tương tác 3D"
            className={`w-[68px] max-sm:w-[60px] shrink-0 border-r flex flex-col items-center py-2 px-1.5 max-sm:px-1 gap-1 z-20 overflow-y-auto no-scrollbar [&>*]:shrink-0 ${surfaceCls}`}
          >
            {(
              [
                {
                  id: "orbit" as const,
                  label: "Xoay",
                  title: "Xoay mô hình (Esc)",
                  icon: Move3D,
                  activeCls: "bg-accent text-accent-ink",
                },
                {
                  id: "inspect" as const,
                  label: "Chọn",
                  title: "Chọn khối, đọc kích thước (V). Giữ Shift để chọn thêm",
                  icon: MousePointerClick,
                  activeCls: "bg-accent text-accent-ink",
                },
                {
                  id: "marquee" as const,
                  label: "Quét",
                  title: "Quét chọn nhiều khối (Q). Kéo sang phải: khối nằm trọn trong khung. Kéo sang trái: khối chạm khung",
                  icon: BoxSelect,
                  activeCls: "bg-accent text-accent-ink",
                },
                {
                  id: "measure" as const,
                  label: "Đo",
                  title: "Đo khoảng cách 2 điểm (R)",
                  icon: Ruler,
                  activeCls: "bg-accent text-accent-ink",
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = toolMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setToolMode(t.id)}
                  aria-label={t.title}
                  aria-pressed={active}
                  title={t.title}
                  className={`w-full min-h-[50px] rounded-[8px] flex flex-col items-center justify-center gap-1 transition-tactile ${
                    active
                      ? t.activeCls
                      : "text-ink-secondary hover:text-ink hover:bg-surface-hover"
                  }`}
                >
                  <Icon className="w-[19px] h-[19px]" />
                  <span className="text-xs font-medium leading-none">{t.label}</span>
                </button>
              );
            })}

            <div className={`w-8 h-px my-0.5 ${dividerCls}`} aria-hidden="true" />

            <button
              type="button"
              onClick={startNewMarkupSession}
              aria-label="Vẽ ghi chú trên mô hình (M)"
              title="Phác thảo, khoanh mây & ghi chú trực tiếp trên 3D (Phím M)"
              className="w-full min-h-[50px] rounded-[8px] flex flex-col items-center justify-center gap-1 text-ink-secondary hover:text-ink hover:bg-surface-subtle transition-tactile"
            >
              <PenTool className="w-[19px] h-[19px]" />
              <span className="text-xs font-medium leading-none">Ghi chú</span>
            </button>

            <div className="mt-auto flex flex-col items-center gap-1 w-full">
              <button
                type="button"
                onClick={() => setShowGrid((v) => !v)}
                aria-label={showGrid ? "Ẩn lưới sàn" : "Hiện lưới sàn"}
                aria-pressed={showGrid}
                title={showGrid ? "Ẩn lưới sàn" : "Hiện lưới sàn"}
                className={`w-full min-h-[50px] rounded-[8px] flex flex-col items-center justify-center gap-1 transition-tactile ${
                  showGrid
                    ? "bg-track text-ink"
                    : "text-ink-muted hover:text-ink hover:bg-surface-hover"
                }`}
              >
                <Grid3X3 className="w-[18px] h-[18px]" />
                <span className="text-xs font-medium leading-none">Lưới</span>
              </button>
              <button
                type="button"
                onClick={() => setDockCollapsed((c) => !c)}
                aria-label={dockCollapsed ? "Hiện bảng thuộc tính (H)" : "Ẩn bảng thuộc tính (H)"}
                aria-pressed={dockCollapsed}
                title="Ẩn / hiện bảng Thuộc tính & công cụ (Phím H)"
                className="w-full min-h-[50px] rounded-[8px] flex flex-col items-center justify-center gap-1 text-ink-muted hover:text-ink hover:bg-surface-subtle transition-tactile"
              >
                {dockCollapsed ? (
                  <PanelRightOpen className="w-[18px] h-[18px]" />
                ) : (
                  <PanelRightClose className="w-[18px] h-[18px]" />
                )}
                <span className="text-xs font-medium leading-none">
                  {dockCollapsed ? "Hiện" : "Ẩn bảng"}
                </span>
              </button>
            </div>
          </nav>
        )}

        {/* 2. Center Open 3D Viewport */}
        <div
          className={`flex-1 min-w-0 relative overflow-hidden flex flex-col ${
            compactScreen && compactPanelOpen && !dockCollapsed && toolMode !== "markup"
              ? "max-md:mb-[calc((100dvh-80px)/2)] md:mr-[344px]"
              : ""
          }`}
        >
          {/* Dedicated isolated WebGL canvas container (zero React children) */}
          <div
            ref={canvasMountRef}
            className={`absolute inset-0 w-full h-full touch-none ${
              toolMode === "measure" || toolMode === "marquee"
                ? "cursor-crosshair"
                : toolMode === "inspect"
                ? "cursor-pointer"
                : "cursor-grab active:cursor-grabbing"
            }`}
          />

      {/* Rhino-style 3D Viewport Markup Canvas & Floating HUD */}
      {overallRawSize && (
        <ViewportMarkupOverlay
          isEditing={toolMode === "markup"}
          passiveMarkup={activePassiveMarkup}
          items={activeMarkupItems}
          onChangeItems={setActiveMarkupItems}
          editingMarkupId={editingMarkupId}
          editingMarkupName={editingMarkupName}
          onChangeEditingMarkupName={setEditingMarkupName}
          savedMarkups={savedMarkups}
          exportingMarkups={exportingMarkups}
          darkStudio={darkStudio}
          onSaveMarkup={handleSaveActiveMarkup}
          onExportPng={() => handleExportMarkupComposite("download")}
          onInsertToBvkt={
            onAddTechDrawings
              ? () => handleExportMarkupComposite("bvkt")
              : undefined
          }
          onInsertToRender={
            onAddRenderImage
              ? () => handleExportMarkupComposite("render")
              : undefined
          }
          onExitMarkupMode={() => {
            if (editingMarkupId) {
              setActivePassiveMarkupId(editingMarkupId);
            }
            setToolMode("orbit");
          }}
          onStartEditPassive={handleEditSavedMarkup}
          onDismissPassive={() => setActivePassiveMarkupId(null)}
          onEditSavedMarkup={handleEditSavedMarkup}
          onRenameSavedMarkup={handleRenameSavedMarkup}
          onDeleteSavedMarkup={handleDeleteSavedMarkup}
          onBatchExportMarkups={handleBatchExportMarkups}
        />
      )}

      {/* Live Marquee Box-Selection Overlay (zero backdrop-blur) */}
      {marqueeBox && (
        <div className="pointer-events-none absolute inset-0 z-15 overflow-hidden">
          <div
            className={`absolute border-2 ${
              marqueeBox.mode === "window"
                ? "border-blue-500 bg-blue-500/15"
                : "border-dashed border-emerald-500 bg-emerald-500/15"
            }`}
            style={{
              left: `${Math.min(marqueeBox.startX, marqueeBox.currentX)}px`,
              top: `${Math.min(marqueeBox.startY, marqueeBox.currentY)}px`,
              width: `${Math.abs(marqueeBox.currentX - marqueeBox.startX)}px`,
              height: `${Math.abs(marqueeBox.currentY - marqueeBox.startY)}px`,
            }}
          >
            <span
              className={`absolute -top-6 left-0 px-1.5 py-0.5 rounded text-xs font-semibold whitespace-nowrap shadow-sm ${
                marqueeBox.mode === "window" ? "bg-blue-600 text-white" : "bg-success text-on-success"
              }`}
            >
              {marqueeBox.mode === "window" ? "Trong khung (Trái → Phải)" : "Chạm khung (Phải → Trái)"}
            </span>
          </div>
        </div>
      )}

      {/* Projected 2D Measurement Labels Overlay */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {toolMode !== "markup" && measurements.map((m, idx) => {
          const proj = projectedLabels.find((p) => p.id === m.id);
          if (!proj || !proj.visible) return null;
          const distLabel = formatLength(m.rawDistance, sourceScale, displayUnit);
          return (
            <div
              key={m.id}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${proj.x}px`, top: `${proj.y}px` }}
            >
              <div className="flex items-center gap-0.5 rounded-md border border-red-500/80 bg-slate-900/95 pl-2 pr-0.5 py-0.5 text-xs text-white shadow-md">
                <span className="tabular-nums font-semibold whitespace-nowrap">
                  #{idx + 1}: {distLabel}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(distLabel, m.id)}
                  className="w-6 h-6 max-lg:w-8 max-lg:h-8 ml-1 inline-flex items-center justify-center text-slate-300 hover:text-white rounded"
                  title="Sao chép khoảng cách"
                  aria-label={`Sao chép khoảng cách ${distLabel}`}
                >
                  {copiedKey === m.id ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteMeasurement(m.id)}
                  className="w-6 h-6 max-lg:w-8 max-lg:h-8 inline-flex items-center justify-center text-slate-300 hover:text-red-400 rounded"
                  title="Xóa đường đo"
                  aria-label={`Xóa đường đo ${idx + 1}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}

        {/* Subtle leader lines for de-overlapped 3D spec pins */}
        {showSpecPins && projectedSpecPins.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
            aria-hidden="true"
          >
            {projectedSpecPins.map((pin) => {
              if (!pin.visible) return null;
              const dist = Math.hypot(pin.x - pin.anchorX, pin.y - pin.anchorY);
              if (dist < 10) return null;
              const active = hoveredSpecPinKey === pin.key || pin.isSelected;
              return (
                <g key={`leader-${pin.key}`}>
                  <line
                    x1={pin.anchorX}
                    y1={pin.anchorY}
                    x2={pin.x}
                    y2={pin.y}
                    stroke={active ? "#14b8a6" : "#64748b"}
                    strokeWidth={active ? 1.5 : 1}
                    strokeOpacity={active ? 0.9 : 0.45}
                    strokeDasharray={active ? undefined : "2 2"}
                  />
                  <circle
                    cx={pin.anchorX}
                    cy={pin.anchorY}
                    r={active ? 3 : 2}
                    fill={active ? "#14b8a6" : "#64748b"}
                    fillOpacity={active ? 0.95 : 0.6}
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Projected 3D Production Specification Callout Pins (Compact Dots / Selected-Only / De-overlapped Full) */}
        {showSpecPins &&
          projectedSpecPins.map((pin) => {
            if (!pin.visible) return null;
            // Đang đo hoặc quét chọn: nhãn không được chặn cú click xuống mô hình
            const pinPointerCls =
              toolMode === "measure" || toolMode === "marquee"
                ? "pointer-events-none [&_*]:pointer-events-none"
                : "pointer-events-auto";
            const isHovered = hoveredSpecPinKey === pin.key;
            const someHovered = hoveredSpecPinKey !== null;
            const showFullCard =
              specPinMode === "selected" ||
              (specPinMode === "dots" && (isHovered || pin.isSelected));

            const handleOpenPin = () => {
              if (pin.kind === "group") {
                const grp = groupById(pin.targetId);
                if (grp) {
                  handleSelectGroupFromList(grp, false, false);
                  openSpecEditorForGroup(grp);
                }
              } else {
                const part = parts.find((p) => p.uuid === pin.targetId);
                if (part) {
                  handleSelectPartFromList(part, false, false);
                  openSpecEditorForPart(part);
                }
              }
            };

            // Mode 1 & 2: Compact Numbered Dot (expands cleanly on hover or selection)
            if (specPinMode === "dots" || specPinMode === "selected") {
              return (
                <div
                  key={pin.key}
                  className={`${pinPointerCls} absolute -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150 ${
                    isHovered
                      ? "z-30 opacity-100"
                      : pin.isSelected
                      ? "z-20 opacity-100"
                      : someHovered
                      ? "z-10 opacity-40"
                      : "z-10 opacity-95"
                  }`}
                  style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
                  onMouseEnter={() => setHoveredSpecPinKey(pin.key)}
                  onMouseLeave={() =>
                    setHoveredSpecPinKey((curr) => (curr === pin.key ? null : curr))
                  }
                >
                  {/* Floating Expanded Spec Card on Hover / Selected */}
                  {showFullCard && (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={handleOpenPin}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleOpenPin();
                        }
                      }}
                      className="cursor-pointer absolute left-1/2 bottom-full mb-2 -translate-x-1/2 w-max max-w-[260px] rounded-[9px] border border-bar-line bg-bar px-3 py-2 text-left text-xs text-bar-ink shadow-float"
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-semibold truncate max-w-[185px]">
                          #{pin.index} · {pin.name}
                        </span>
                        <span className="text-xs text-bar-ink-muted font-medium shrink-0">
                          Sửa
                        </span>
                      </div>
                      <p className="text-xs leading-snug text-bar-ink break-words">
                        {pin.fullSummary}
                      </p>
                    </div>
                  )}

                  {/* Compact Numbered CAD Balloon Dot (≥24×24px WCAG 2.5.8) */}
                  <button
                    type="button"
                    onClick={handleOpenPin}
                    aria-label={`${pin.name}: ${pin.fullSummary}`}
                    className={`flex items-center justify-center rounded-full tabular-nums font-bold transition-transform duration-150 shadow-float w-6 h-6 text-xs relative after:absolute after:-inset-2.5 lg:after:hidden ${
                      isHovered || pin.isSelected
                        ? "bg-success text-on-success ring-2 ring-white scale-110"
                        : "bg-bar text-bar-ink ring-1 ring-white/80 hover:scale-110 hover:bg-success hover:text-on-success"
                    }`}
                  >
                    {pin.index}
                  </button>
                </div>
              );
            }

            // Mode 3: Full Labels (De-overlapped + Hover Elevate)
            return (
              <div
                key={pin.key}
                className={`${pinPointerCls} absolute -translate-x-1/2 -translate-y-1/2 transition-opacity ${
                  isHovered
                    ? "z-30 opacity-100"
                    : pin.isSelected
                    ? "z-20 opacity-100"
                    : someHovered
                    ? "z-10 opacity-50"
                    : "z-10 opacity-95"
                }`}
                style={{ left: `${pin.x}px`, top: `${pin.y}px` }}
                onMouseEnter={() => setHoveredSpecPinKey(pin.key)}
                onMouseLeave={() =>
                  setHoveredSpecPinKey((curr) => (curr === pin.key ? null : curr))
                }
              >
                <button
                  type="button"
                  onClick={handleOpenPin}
                  title={`${pin.name}\nQuy cách: ${pin.fullSummary}\n(Click để chỉnh sửa quy cách)`}
                  className={`group flex items-center gap-1.5 rounded-[7px] border px-2 py-1 text-xs text-bar-ink shadow-float transition-colors ${
                    isHovered || pin.isSelected
                      ? "border-success bg-bar"
                      : "border-bar-line bg-bar hover:border-success"
                  }`}
                >
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-success text-on-success tabular-nums font-bold text-[10px] shrink-0">
                    {pin.index}
                  </span>
                  <span className="font-semibold max-w-[95px] truncate">
                    {pin.name}
                  </span>
                  <span className="text-bar-ink-muted">·</span>
                  <span className="max-w-[120px] truncate">{pin.shortSpec}</span>
                </button>
              </div>
            );
          })}
      </div>

      {/* Top-Center Floating Camera Pill: Tập trung (Fit) + 3D / Trước / Bên / Trên */}
      {overallRawSize && !dockCollapsed && toolMode !== "markup" && (
        <div className={`pointer-events-none absolute top-3 z-20 flex items-center gap-1.5 ${showAiChat && !compactScreen ? "right-3" : "left-1/2 -translate-x-1/2"}`}>
          <div
            role="group"
            aria-label="Góc nhìn camera 3D"
            className={`pointer-events-auto rounded-[10px] border p-1 shadow-float flex items-center gap-0.5 ${surfaceCls}`}
          >
            <button
              type="button"
              onClick={() => goToCameraPreset("fit")}
              aria-label="Tập trung / Căn vừa toàn bộ mô hình"
              title="Đưa cả mô hình vào vừa khung (0)"
              className="flex items-center gap-1.5 px-2.5 h-[30px] max-lg:h-10 rounded-[7px] text-xs font-semibold text-ink hover:bg-surface-hover transition-tactile whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5 text-accent" />
              <span className={compactPanelOpen ? "max-lg:sr-only" : "max-sm:sr-only"}>Vừa khung</span>
            </button>
            <div className={`w-px h-4 mx-0.5 ${dividerCls}`} aria-hidden="true" />
            {(
              [
                { id: "iso", label: "3D" },
                { id: "front", label: "Trước" },
                { id: "left", label: "Trái" },
                { id: "top", label: "Trên" },
              ] as { id: CameraPreset; label: string }[]
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => goToCameraPreset(preset.id)}
                className="px-2.5 max-sm:px-2 max-[380px]:!px-1 h-[30px] max-lg:h-10 max-lg:min-w-[34px] rounded-[7px] text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover transition-tactile whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
            <div className={`w-px h-4 mx-0.5 ${dividerCls}`} aria-hidden="true" />
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={viewportMenu?.kind === "view"}
              onClick={(e) => {
                const at = e.currentTarget.getBoundingClientRect();
                const box = canvasMountRef.current!.getBoundingClientRect();
                setViewportMenu(viewportMenu?.kind === "view" ? null : { kind: "view", x: at.right - box.left - 254, y: at.bottom - box.top + 8 });
              }}
              title="Góc nhìn khác, chiếu song song, kiểu hiển thị"
              className="flex items-center gap-1 px-2.5 max-sm:px-2 max-[380px]:!px-1 h-[30px] max-lg:h-10 rounded-[7px] text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover transition-tactile whitespace-nowrap"
            >
              Kiểu xem
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Top-Right Compact Expand Toggle when Inspector is collapsed */}
      {overallRawSize && dockCollapsed && toolMode !== "markup" && (
        <button
          type="button"
          onClick={() => {
            setDockCollapsed(false);
            setCompactPanelOpen(true);
          }}
          className={`pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-1.5 px-3 h-[38px] max-lg:h-11 rounded-[10px] border text-xs font-semibold shadow-float transition-tactile ${surfaceCls} hover:bg-surface-hover`}
          title="Hiện bảng Thuộc tính & Công cụ (Phím H)"
        >
          <PanelRightOpen className="w-3.5 h-3.5 text-accent" />
          <span>Thuộc tính (H)</span>
        </button>
      )}

      {/* Màn hình hẹp: nút mở bảng thuộc tính, vì bảng không đứng sẵn cạnh hình */}
      {overallRawSize && compactScreen && !compactPanelOpen && !dockCollapsed && toolMode !== "markup" && (
        <button
          type="button"
          onClick={() => setCompactPanelOpen(true)}
          className={`pointer-events-auto absolute top-[68px] right-3 z-20 flex items-center gap-1.5 px-3 h-11 rounded-[10px] border text-xs font-semibold shadow-float transition-tactile ${surfaceCls} hover:bg-surface-hover`}
        >
          <PanelRightOpen className="w-3.5 h-3.5 text-accent" />
          <span>Thuộc tính</span>
        </button>
      )}

      {/* Hidden / Isolated geometry restore bar */}
      {((toast && !showOrthoModal && toolMode !== "markup") || openPath.length > 0 || (hiddenPartUuids.length > 0 && !(compactScreen && compactPanelOpen && specView !== "all"))) && (
        // Đang ghi chú: thanh Lưu / Thoát chiếm giữa phía trên, nên dải này lùi xuống góc trái dưới thanh đó
        <div
          className={`pointer-events-none absolute z-30 flex flex-col items-center gap-1.5 w-max max-w-[calc(100%-16px)] [&>*]:pointer-events-auto ${
            toolMode === "markup"
              ? "left-4 top-[64px] max-xl:top-[108px] max-lg:top-[72px] max-sm:top-[172px]"
              : `left-1/2 -translate-x-1/2 top-14 ${compactPanelOpen ? "max-lg:top-[64px]" : "max-lg:top-[120px]"}`
          }`}
        >
          {openPath.length > 0 && toolMode !== "markup" && (
            <nav aria-label="Nhóm đang mở" className="flex items-center gap-0.5 max-w-full rounded-[10px] border border-line bg-surface pl-1 pr-1.5 py-1 text-xs text-ink shadow-float whitespace-nowrap">
              <button type="button" onClick={() => enterGroup(null)} className="btn btn-sm btn-bare shrink-0" title="Ra khỏi mọi nhóm">
                Cả mô hình
              </button>
              {openPath.length > 1 && (
                <span className={`shrink-0 inline-flex items-center gap-0.5 text-ink-muted ${openPath.length > 2 ? "" : "sm:hidden"}`}>
                  <ChevronRight className="w-3.5 h-3.5" />…
                </span>
              )}
              {openPath.slice(-2).map((n, i, shown) => (
                <React.Fragment key={n.id}>
                  <ChevronRight className={`w-3.5 h-3.5 shrink-0 text-ink-muted ${i < shown.length - 1 ? "max-sm:hidden" : ""}`} />
                  {i < shown.length - 1 ? (
                    <button type="button" onClick={() => enterGroup(n.id)} title={n.name} className="btn btn-sm btn-bare min-w-0 max-w-[140px] max-sm:hidden">
                      <span className="truncate">{n.name}</span>
                    </button>
                  ) : (
                    <span title={n.name} className="px-1.5 font-semibold shrink-0 max-w-[200px] max-lg:max-w-[130px] max-sm:max-w-[84px] truncate">{n.name}</span>
                  )}
                </React.Fragment>
              ))}
              <button type="button" onClick={() => enterGroup(openPath.at(-2)?.id ?? null)} className="btn btn-sm btn-line ml-1 shrink-0" title="Ra ngoài một cấp (Esc)">
                <LogOut />
                Ra ngoài
              </button>
            </nav>
          )}
          {hiddenPartUuids.length > 0 && !(compactScreen && compactPanelOpen && specView !== "all") && (
          <div className="flex items-center gap-2 rounded-[10px] border border-warning-border bg-warning-soft pl-3 pr-1.5 py-1.5 text-xs font-medium text-ink shadow-float whitespace-nowrap">
            <EyeOff className="w-3.5 h-3.5 text-warning" />
            <span className={`max-w-[260px] max-lg:max-w-[130px] max-sm:max-w-[110px] truncate ${isolated && hiddenBefore ? "max-sm:hidden" : ""}`} title={isolated?.name}>
              {isolated
                ? `${compactScreen ? "Chỉ hiện" : "Đang chỉ hiện"}: ${isolated.name}`
                : specView === "untagged"
                ? taggedUuidSet.size >= parts.length
                  ? "Mọi khối đã gắn quy cách"
                  : `Đang ẩn khối đã gắn (${taggedGroupIds.length || taggedPartUuids.length})`
                : specView === "tagged"
                ? "Chỉ hiện khối đã gắn"
                : `Đang ẩn ${hiddenPartUuids.length} chi tiết`}
            </span>
            {isolated && hiddenBefore && (
              <button type="button" onClick={leaveIsolation} className="btn btn-sm btn-line ml-1" title="Trả lại các khối và góc nhìn như trước (I)">
                <Undo2 />
                Quay lại
              </button>
            )}
            <button type="button" onClick={showEverything} className={`btn btn-sm btn-line ${isolated && hiddenBefore ? "" : "ml-1"}`}>
              <Eye />
              {isolated && !hiddenBefore ? "Hiện lại tất cả" : "Hiện tất cả"}
            </button>
          </div>
          )}
          {toast && !showOrthoModal && toolMode !== "markup" && (
            <div role="status" aria-live="polite" className={`${TOAST} !pointer-events-none`}>
              {toast}
            </div>
          )}
        </div>
      )}

      {viewportMenu && toolMode !== "markup" && (
        <ViewportMenu
          key={viewportMenu.kind}
          x={viewportMenu.x}
          y={viewportMenu.y}
          label={viewportMenu.kind === "view" ? "Kiểu xem" : "Việc với khối này"}
          title={viewportMenu.kind === "object" && selectedPartUuids.length > 0 ? selectionName : undefined}
          items={viewportMenu.kind === "view" ? viewMenuItems : objectMenuItems}
          onClose={closeViewportMenu}
        />
      )}

      {/* Embedded 3D AI Assistant Chatbox */}
      <Viewer3DAiChat
        isOpen={showAiChat}
        onClose={() => setShowAiChat(false)}
        darkStudio={darkStudio}
        hasModel={Boolean(overallRawSize)}
        modelName={modelName}
        groupCount={allGroups.length}
        getSceneContext={getAiSceneContext}
        captureViewportForAi={captureViewportForAi}
        executeFunctionCalls={executeAiFunctionCalls}
      />

      {/* Lời báo ngắn khi đang ghi chú; các lúc khác nó nằm dưới dải đường đi nhóm và dải ẩn hiện */}
      {toast && !showOrthoModal && toolMode === "markup" && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none absolute inset-x-3 z-40 flex justify-center top-[72px] max-xl:top-[156px] ${
            hiddenPartUuids.length > 0 ? "max-lg:top-[133px] max-sm:top-[225px]" : "max-lg:top-[125px] max-sm:top-[177px]"
          }`}
        >
          <div className={TOAST}>{toast}</div>
        </div>
      )}

      {/* WebGL Context Lost Banner */}
      {webglLost && (
        <div className="relative z-30 mx-auto mt-6 max-w-md rounded-[10px] border border-warning-border bg-warning-soft p-4 text-center text-sm text-ink shadow-float">
          <p className="font-semibold">Kết nối đồ họa WebGL tạm thời bị gián đoạn</p>
          <p className="mt-1 text-xs text-ink-secondary">
            Hệ thống đang tự động khôi phục. Nếu không thấy mô hình, hãy đóng và mở lại nút Xem 3D.
          </p>
        </div>
      )}

      {loadingModel && <Loading3DCard name={loadingFile.name} bytes={loadingFile.bytes} inViewport />}

      {/* Drag-and-Drop Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-accent-soft/85 border-2 border-dashed border-accent m-3 rounded-[12px]">
          <div className="px-6 py-4 text-center max-w-md">
            <Upload className="w-8 h-8 text-accent mx-auto mb-2" />
            <p className="text-[18px] font-semibold text-ink">Thả file mô hình 3D hoặc gói .ZIP vào đây</p>
            <p className="text-[13.5px] text-ink-secondary mt-1">
              Hỗ trợ {SUPPORTED_3D_SHORT_LABEL} (có thể thả kèm .MTL / .BIN / ảnh texture)
            </p>
          </div>
        </div>
      )}

      {/* Zero-State Center Card (when no model is loaded yet) */}
      {!overallRawSize && !loadingModel && (
        <div className="relative z-20 flex-1 flex items-center justify-center p-6 pointer-events-none">
          <div
            className={`pointer-events-auto w-full max-w-lg rounded-[12px] border p-8 text-center shadow-modal ${surfaceCls}`}
          >
            <h2 className="text-[22px] font-semibold tracking-[-0.015em] text-ink">
              Mở mô hình gian hàng
            </h2>
            <p className="text-sm mt-2 leading-relaxed text-ink-secondary">
              Xem kích thước, gắn quy cách từng khối, rồi xuất bản vẽ cho xưởng.
            </p>

            {loadError && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-danger-border bg-danger-soft p-3 text-left text-xs text-danger">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{loadError}</span>
              </div>
            )}

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn btn-main !min-h-11 !px-5 max-sm:w-full"
              >
                <Upload />
                Chọn file 3D
              </button>
              <button
                type="button"
                onClick={loadDemoBooth}
                className="btn btn-line !min-h-11 !px-4 max-sm:w-full"
              >
                Xem thử booth mẫu
              </button>
            </div>

            <p className="text-xs mt-5 leading-relaxed text-ink-muted">
              Hỗ trợ: {SUPPORTED_3D_FULL_LABEL}.
            </p>
          </div>
        </div>
      )}

      {/* Error Notice when a model is already loaded and replacement failed */}
      {overallRawSize && loadError && (
        <div className="relative z-30 mx-auto mt-3 max-w-lg px-4">
          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2 text-xs text-ink shadow-float">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-danger" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => setLoadError(null)}
              aria-label="Đóng thông báo" className="btn btn-sm btn-bare btn-icon"
            >
              <X />
            </button>
          </div>
        </div>
      )}

          {/* Bottom-Center Slim Action Pill (Clean, Zero Viewport Occlusion) */}
          {overallRawSize && !dockCollapsed && toolMode !== "markup" && (
            <div className="pointer-events-none absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 w-max max-w-[95%]">
              {toolMode !== "measure" && selectedPartUuids.length === 0 && !(compactScreen && compactPanelOpen) && (
                <p className="rounded-[8px] px-3 py-1.5 text-xs text-center text-ink-secondary bg-surface/85 [@media(max-height:480px)]:hidden">
                  {toolMode === "inspect"
                    ? `${compactScreen ? "Chạm" : "Bấm"} vào một khối để xem kích thước${compactScreen ? "" : " · giữ Shift để chọn thêm"}`
                    : toolMode === "marquee"
                    ? `Kéo một khung quanh các khối cần chọn${compactScreen ? "" : " · Esc để thoát"}`
                    : compactScreen
                    ? "1 ngón để xoay · 2 ngón để phóng"
                    : "Kéo chuột trái để xoay · chuột phải để dời · lăn để phóng"}
                </p>
              )}
              {compactScreen && !compactPanelOpen && toolMode !== "measure" && selectedCombinedInfo && selectedParts.length > 0 && (
                // Bảng thuộc tính đang đóng: đưa việc chính (gắn quy cách) ra ngay dưới tay
                <div className={`pointer-events-auto w-[min(440px,calc(100vw-86px))] rounded-[12px] border pl-3.5 pr-1.5 py-1.5 max-sm:pb-2 max-sm:pr-2 shadow-float flex flex-wrap items-center gap-2 max-sm:gap-y-1 ${surfaceCls}`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink">
                      {selectionMatchesExactGroups
                        ? selectedCompleteGroups.length === 1
                          ? selectedCompleteGroups[0].name
                          : `Đã chọn ${selectedCompleteGroups.length} nhóm`
                        : selectedParts.length === 1
                        ? selectedParts[0].name
                        : `Đã chọn ${selectedParts.length} chi tiết`}
                    </p>
                    <p className="truncate tabular-nums text-xs text-ink-secondary">
                      {formatWxHxD(selectedCombinedInfo.rawSize, sourceScale, displayUnit)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openSpecEditorForSelection}
                    className="btn btn-line shrink-0 max-sm:order-last max-sm:basis-full max-sm:-ml-1.5"
                  >
                    <Tag className="text-accent" />
                    {selectionHasSpec ? "Sửa quy cách" : "Gắn quy cách"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      selectedPartUuidsRef.current = [];
                      setSelectedPartUuids([]);
                      engineRef.current?.applySelectedHighlights([]);
                    }}
                    aria-label="Bỏ chọn"
                    className="shrink-0 w-10 h-10 inline-flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-subtle"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              {toolMode === "measure" && (
                <div
                  className={`pointer-events-auto rounded-[12px] border pl-3.5 pr-1.5 max-sm:px-3 py-1.5 shadow-float flex flex-wrap items-center justify-center gap-2 text-xs ${surfaceCls}`}
                >
                  <span className="font-medium whitespace-nowrap max-sm:-order-2">
                    {pendingPointA ? "Bấm điểm thứ hai" : "Bấm điểm thứ nhất để đo"}
                    {hoverSnapped ? " · Bắt góc" : ""}
                  </span>
                  <div className={`max-sm:hidden w-px h-4 ${dividerCls}`} />
                  <button
                    type="button"
                    onClick={() => setSnapToVertex((v) => !v)}
                    aria-pressed={snapToVertex}
                    title="Tự hút vào góc gần nhất khi bấm điểm đo"
                    className={`flex items-center gap-1.5 px-2.5 h-[34px] max-lg:h-[42px] rounded-[7px] border text-xs font-medium transition-colors ${
                      snapToVertex
                        ? "border-accent-border bg-accent-soft text-ink"
                        : "border-line-strong text-ink-secondary"
                    }`}
                  >
                    <Magnet className="w-4 h-4" />
                    Bắt góc
                  </button>
                  <div role="group" aria-label="Hướng đo" className="seg">
                    {(
                      [
                        { id: "none", label: "Tự do" },
                        { id: "x", label: "X" },
                        { id: "y", label: "Y" },
                        { id: "z", label: "Z" },
                      ] as { id: AxisLock; label: string }[]
                    ).map((ax) => (
                      <button
                        key={ax.id}
                        type="button"
                        onClick={() => setAxisLock(ax.id)}
                        aria-pressed={axisLock === ax.id}
                        title={ax.id === "none" ? "Đo thẳng giữa 2 điểm" : `Chỉ đo theo trục ${ax.label}`}
                        className={axisLock === ax.id ? PICKED : ""}
                      >
                        {ax.label}
                      </button>
                    ))}
                  </div>
                  {measurements.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRightInspectorTab("outliner");
                        setShowMeasureList(true);
                        setShowPartsDrawer(false);
                        setShowMarkupsDrawer(false);
                        setCompactPanelOpen(true);
                      }}
                      className="btn btn-line max-sm:-order-1"
                    >
                      {measurements.length} đường đo
                    </button>
                  )}
                </div>
              )}

              {compactScreen && (
                <div className={`pointer-events-auto relative rounded-[12px] border p-1.5 shadow-float flex items-center gap-1.5 ${surfaceCls}`}>{exportButtons}</div>
              )}
            </div>
          )}
        </div>

        {/* 3. Right Docked Inspector Panel (Thuộc tính & Danh sách — modern 3D software style) */}
        {overallRawSize && !dockCollapsed && toolMode !== "markup" && (!compactScreen || compactPanelOpen) && (
          <aside
            aria-label="Bảng thuộc tính và danh sách khối 3D"
            className={
              compactScreen
                ? `absolute z-30 flex flex-col overflow-hidden shadow-float inset-x-0 bottom-0 h-1/2 border-t md:left-auto md:top-0 md:h-auto md:w-[344px] md:border-t-0 md:border-l ${surfaceCls}`
                : `w-[344px] shrink-0 border-l flex flex-col overflow-hidden z-20 ${surfaceCls}`
            }
          >
            <div
              className={`shrink-0 border-b border-line grid ${
                compactScreen ? "h-12 grid-cols-[1fr_1fr_48px]" : "h-11 grid-cols-2"
              }`}
            >
              <button
                type="button"
                onClick={() => setRightInspectorTab("properties")}
                className={`inline-flex items-center justify-center gap-1.5 text-[13.5px] border-b-2 transition-colors cursor-pointer ${
                  rightInspectorTab === "properties"
                    ? "border-accent font-semibold text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                <span>Thuộc tính</span>
              </button>
              <button
                type="button"
                onClick={() => setRightInspectorTab("outliner")}
                className={`inline-flex items-center justify-center gap-1.5 text-[13.5px] border-b-2 transition-colors cursor-pointer ${
                  rightInspectorTab === "outliner"
                    ? "border-accent font-semibold text-ink"
                    : "border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                <span>Danh sách ({allGroups.length})</span>
              </button>
              {compactScreen && (
                <button
                  type="button"
                  onClick={() => setCompactPanelOpen(false)}
                  aria-label="Đóng bảng thuộc tính"
                  title="Đóng bảng thuộc tính"
                  className="flex items-center justify-center border-l border-line text-ink-muted hover:text-ink hover:bg-surface-subtle"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {rightInspectorTab === "properties" ? (
              <PanelScroll key={selectedParts.length > 0 ? "selection" : "model"}>
                {selectedParts.length > 0 && selectedCombinedInfo ? (
                  <>
                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {(() => {
                            const singleRenameTarget =
                              selectionMatchesExactGroups && selectedCompleteGroups.length === 1
                                ? {
                                    kind: "group" as const,
                                    id: selectedCompleteGroups[0].id,
                                    name: selectedCompleteGroups[0].name,
                                  }
                                : !selectionMatchesExactGroups && selectedParts.length === 1
                                ? {
                                    kind: "part" as const,
                                    id: selectedParts[0].uuid,
                                    name: selectedParts[0].name,
                                  }
                                : null;

                            const isRenamingBar =
                              singleRenameTarget !== null &&
                              renamingTarget?.source === "bar" &&
                              renamingTarget.kind === singleRenameTarget.kind &&
                              renamingTarget.id === singleRenameTarget.id;

                            if (isRenamingBar && singleRenameTarget) {
                              return (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    commitRename();
                                  }}
                                  className="flex items-center gap-1"
                                >
                                  <input
                                    type="text"
                                    autoFocus
                                    value={renameDraft}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Escape") {
                                        e.stopPropagation();
                                        cancelRename();
                                      }
                                    }}
                                    className="flex-1 min-w-0 px-2 py-1 text-xs font-semibold rounded border border-accent bg-canvas text-ink outline-none"
                                  />
                                  <button
                                    type="submit"
                                    className="p-1 rounded bg-success text-on-success"
                                    title="Lưu tên"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={cancelRename}
                                    className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-danger"
                                    title="Hủy"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </form>
                              );
                            }

                            if (singleRenameTarget) {
                              return (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startRename(
                                        singleRenameTarget.kind,
                                        singleRenameTarget.id,
                                        singleRenameTarget.name,
                                        "bar"
                                      )
                                    }
                                    className="text-[16px] font-semibold text-ink truncate hover:underline decoration-dotted text-left max-lg:min-h-10"
                                    title="Click để đổi tên khối"
                                  >
                                    {singleRenameTarget.name}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startRename(
                                        singleRenameTarget.kind,
                                        singleRenameTarget.id,
                                        singleRenameTarget.name,
                                        "bar"
                                      )
                                    }
                                    className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-accent shrink-0"
                                    title="Đổi tên khối"
                                    aria-label="Đổi tên khối"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              );
                            }

                            return (
                              <div className="text-[16px] font-semibold text-ink truncate">
                                {selectionMatchesExactGroups
                                  ? `Đã chọn ${selectedCompleteGroups.length} khối`
                                  : `Đã chọn ${selectedParts.length} chi tiết`}
                              </div>
                            );
                          })()}
                          <div className="text-xs text-ink-muted mt-0.5 truncate" title={selectionLayer}>
                            {selectedContainers.length > 0
                              ? `${selectedParts.length} chi tiết${selectedNodes.length === 1 ? " trong nhóm" : ""}`
                              : canMoveOut
                              ? `Trong nhóm ${treeIndex.byId.get(treeIndex.parent.get(selectedNodes[0].id) ?? "")?.name ?? ""}`
                              : "Chi tiết lẻ"}
                            {selectionLayer && ` · Layer ${selectionLayer}`}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            selectedPartUuidsRef.current = [];
                            setSelectedPartUuids([]);
                                                  engineRef.current?.applySelectedHighlights([]);
                          }}
                          className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-surface-subtle shrink-0"
                          title="Bỏ chọn (Esc)"
                          aria-label="Bỏ chọn"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="seg [&>button]:flex-1">
                        <button
                          type="button"
                          onClick={() => setSelectByGroup(true)}
                          className={selectByGroup ? PICKED : ""}
                        >
                          Cả nhóm
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectByGroup(false)}
                          className={!selectByGroup ? PICKED : ""}
                        >
                          Từng chi tiết
                        </button>
                      </div>
                    </div>

                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-semibold text-ink">Kích thước khối</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => focusCameraOnPartUuids(selectedPartUuids)}
                            className="btn btn-sm btn-bare"
                            title="Zoom gần khối đang chọn"
                          >
                            <Crosshair />
                            <span>Tới gần</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                formatWxHxD(selectedCombinedInfo.rawSize, sourceScale, displayUnit, true),
                                "selected-parts"
                              )
                            }
                            className="btn btn-sm btn-bare"
                          >
                            {copiedKey === "selected-parts" ? (
                              <Check className="w-3 h-3 text-success" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedKey === "selected-parts" ? "Đã chép" : "Chép"}</span>
                          </button>
                        </div>
                      </div>
                      <SizeReadout rawSize={selectedCombinedInfo.rawSize} sourceScale={sourceScale} unit={displayUnit} />
                    </div>

                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <span className="block text-[13.5px] font-semibold text-ink">Quy cách vật liệu</span>
                      {(() => {
                        const activeSpecSummary =
                          selectionMatchesExactGroups && selectedCompleteGroups.length === 1
                            ? formatSpecSummary(getGroupSpec(selectedCompleteGroups[0]))
                            : !selectionMatchesExactGroups && selectedParts.length === 1
                            ? formatSpecSummary(getPartSpec(selectedParts[0].uuid))
                            : "";
                        const hasSpec = Boolean(activeSpecSummary);
                        return (
                          <button
                            type="button"
                            onClick={openSpecEditorForSelection}
                            className={`w-full rounded-[8px] border text-left transition-tactile flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                              hasSpec
                                ? "border-success-border bg-success-soft text-ink hover:border-success"
                                : "border-transparent bg-accent hover:bg-accent-hover text-accent-ink"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-semibold flex items-center gap-2">
                                <Tag className={`w-4 h-4 shrink-0 ${hasSpec ? "text-success" : ""}`} />
                                <span>{hasSpec ? "Đã gắn quy cách" : "Gắn quy cách sản xuất"}</span>
                              </div>
                              {hasSpec && (
                                <div className="text-xs text-ink-secondary mt-1 line-clamp-2">
                                  {activeSpecSummary}
                                </div>
                              )}
                            </div>
                            {hasSpec && <span className="text-xs font-semibold shrink-0 text-accent">Sửa</span>}
                          </button>
                        );
                      })()}
                    </div>

                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <span className="block text-[13.5px] font-semibold text-ink">Sắp xếp và xuất riêng khối này</span>
                      <div className="flex flex-wrap gap-1.5 [@media(max-height:680px)]:gap-1">
                          {canGroup && (
                            <button type="button" onClick={() => handleGroupSelection(true)} className="btn btn-sm btn-line" title="Group: gộp các khối đang chọn thành một nhóm (Ctrl+G)">
                              <Group />
                              Gộp nhóm
                            </button>
                          )}
                          {selectedContainers.length > 0 && (
                            <button type="button" onClick={() => ungroupSelection()} className="btn btn-sm btn-line" title="Ungroup: tách ra một cấp, nhóm con bên trong vẫn còn (Ctrl+Shift+G)">
                              <Ungroup />
                              Tách nhóm
                            </button>
                          )}
                          {selectedContainers.length === 1 && selectedNodes.length === 1 && (
                            <button type="button" onClick={() => enterGroup(selectedContainers[0].id)} className="btn btn-sm btn-line" title="Chọn từng món bên trong nhóm (bấm đúp vào khối cũng được)">
                              <LogIn />
                              Vào trong
                            </button>
                          )}
                          {joinTarget && (
                            <button type="button" onClick={() => handleMoveInto(joinTarget.id)} className="btn btn-sm btn-line max-w-full" title={`Thêm các khối đang chọn vào nhóm ${joinTarget.name}`}>
                              <FolderPlus />
                              <span className="truncate">Thêm vào {joinTarget.name}</span>
                            </button>
                          )}
                          {canMoveOut && (
                            <button type="button" onClick={handleMoveOut} className="btn btn-sm btn-line" title="Lấy khối này ra khỏi nhóm đang chứa nó">
                              <LogOut />
                              Đưa ra ngoài
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleIsolateRef.current()}
                            className="btn btn-sm btn-line"
                            title="Ẩn hết xung quanh, chỉ để lại khối này (I)"
                          >
                            {isolated ? <Undo2 /> : <ScanEye />}
                            {isolated ? "Quay lại như cũ" : "Chỉ hiện khối này"}
                          </button>
                          <button
                            type="button"
                            onClick={hideSelection}
                            className="btn btn-sm btn-line"
                          >
                            <EyeOff />
                            Ẩn khối
                          </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            selectionMatchesExactGroups
                              ? openOrthoModal({
                                  onlyGroupIds: selectedCompleteGroups.map((g) => g.id),
                                  tab: "bvkt",
                                })
                              : openOrthoModal({ onlyPartUuids: selectedPartUuids, tab: "bvkt" })
                          }
                          className="btn btn-line"
                        >
                          <LayoutGrid />
                          <span>Xuất BVKT</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            selectionMatchesExactGroups
                              ? openOrthoModal({
                                  onlyGroupIds: selectedCompleteGroups.map((g) => g.id),
                                  tab: "cad",
                                })
                              : openOrthoModal({ onlyPartUuids: selectedPartUuids, tab: "cad" })
                          }
                          className="btn btn-line"
                        >
                          <DraftingCompass />
                          <span>Bản vẽ AutoCAD</span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-semibold text-ink">Kích thước cả mô hình</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              formatWxHxD(overallRawSize, sourceScale, displayUnit, true),
                              "overall-panel"
                            )
                          }
                          className="btn btn-sm btn-bare"
                        >
                          {copiedKey === "overall-panel" ? (
                            <Check className="w-3 h-3 text-success" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedKey === "overall-panel" ? "Đã chép" : "Chép"}</span>
                        </button>
                      </div>
                      <SizeReadout rawSize={overallRawSize} sourceScale={sourceScale} unit={displayUnit} />
                      <p className="text-xs text-ink-secondary">
                        <strong className="font-semibold text-ink tabular-nums">{allGroups.length}</strong> nhóm, gồm{" "}
                        <strong className="font-semibold text-ink tabular-nums">{parts.length}</strong> chi tiết
                      </p>
                    </div>

                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <SpecViewSwitch value={specView} onChange={setSpecView} tagged={taggedGroupIds.length || taggedPartUuids.length} total={allGroups.length} />
                      {nextUntaggedGroup ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              handleSelectGroupFromList(nextUntaggedGroup, true);
                              openSpecEditorForGroup(nextUntaggedGroup);
                            }}
                            className="btn btn-line w-full"
                          >
                            <Tag className="text-accent" />
                            {taggedUuidSet.size === 0 ? "Bắt đầu gắn quy cách" : "Gắn khối tiếp theo"}
                          </button>
                          <p className="text-xs leading-relaxed text-ink-muted [@media(max-height:680px)]:hidden">Hoặc bấm thẳng vào khối trên hình.</p>
                        </>
                      ) : (
                        <p className="flex items-center gap-1.5 text-xs text-success font-semibold"><Check className="w-4 h-4" /> Đã gắn hết, có thể xuất bản vẽ.</p>
                      )}
                    </div>

                    <div className="px-4 py-3 space-y-2 [@media(max-height:680px)]:py-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-semibold text-ink">Hiển thị</span>
                        <label className="inline-flex items-center gap-2 min-h-6 max-lg:min-h-10 text-xs text-ink-secondary cursor-pointer">
                          Lưới sàn
                          <input
                            type="checkbox"
                            checked={showGrid}
                            onChange={(e) => setShowGrid(e.target.checked)}
                            className="w-4 h-4 rounded accent-[var(--accent-primary)] cursor-pointer"
                          />
                        </label>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-ink-secondary">Khi bấm chọn</span>
                        <div className="seg">
                          <button
                            type="button"
                            onClick={() => setSelectByGroup(true)}
                            className={selectByGroup ? PICKED : ""}
                          >
                            Cả nhóm
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectByGroup(false)}
                            className={!selectByGroup ? PICKED : ""}
                          >
                            Từng chi tiết
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <label className="min-w-0 space-y-1">
                          <span className="block text-ink-secondary">Nhãn vật liệu 3D</span>
                          <select
                            value={specPinMode}
                            onChange={(e) => setSpecPinMode(e.target.value as SpecPinDisplayMode)}
                            className="field !min-h-[34px] max-lg:!min-h-[42px] !px-2 !text-[13px] cursor-pointer"
                          >
                            <option value="dots">Chấm số gọn</option>
                            <option value="selected">Khối đang chọn</option>
                            <option value="full">Nhãn đầy đủ</option>
                            <option value="off">Ẩn nhãn</option>
                          </select>
                        </label>
                        <label className="min-w-0 space-y-1" title="Chỉ đổi khi kích thước hiện ra sai 10, 100 hoặc 1000 lần">
                          <span className="block text-ink-secondary">File vẽ theo</span>
                          <select
                            value={sourceScale}
                            onChange={(e) => setSourceScale(e.target.value as SourceScale)}
                            className="field !min-h-[34px] max-lg:!min-h-[42px] !px-2 !text-[13px] cursor-pointer"
                          >
                            <option value="m">mét (m)</option>
                            <option value="cm">xentimét (cm)</option>
                            <option value="mm">milimét (mm)</option>
                          </select>
                        </label>
                      </div>
                    </div>

                    <div className="px-4 py-1.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="btn btn-bare w-full"
                      >
                        <Upload />
                        <span>Mở file 3D khác</span>
                      </button>
                    </div>
                  </>
                )}
              </PanelScroll>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="p-3 border-b border-line space-y-3 shrink-0">
                  <div className="seg [&>button]:flex-auto [&>button]:!px-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPartsDrawerTab("group");
                        setShowMeasureList(false);
                        setShowMarkupsDrawer(false);
                      }}
                      className={!showMeasureList && !showMarkupsDrawer && partsDrawerTab === "group" ? PICKED : ""}
                    >
                      Nhóm
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPartsDrawerTab("mesh");
                        setShowMeasureList(false);
                        setShowMarkupsDrawer(false);
                      }}
                      className={!showMeasureList && !showMarkupsDrawer && partsDrawerTab === "mesh" ? PICKED : ""}
                    >
                      Chi tiết
                    </button>
                    {layerNames.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPartsDrawerTab("layer");
                          setShowMeasureList(false);
                          setShowMarkupsDrawer(false);
                        }}
                        className={!showMeasureList && !showMarkupsDrawer && partsDrawerTab === "layer" ? PICKED : ""}
                      >
                        Layer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowMarkupsDrawer(true);
                        setShowMeasureList(false);
                      }}
                      className={showMarkupsDrawer ? PICKED : ""}
                    >
                      Ghi chú{savedMarkups.length > 0 ? ` (${savedMarkups.length})` : ""}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMeasureList(true);
                        setShowMarkupsDrawer(false);
                      }}
                      className={showMeasureList ? PICKED : ""}
                    >
                      Đo{measurements.length > 0 ? ` (${measurements.length})` : ""}
                    </button>
                  </div>

                  {!showMeasureList && !showMarkupsDrawer && (
                  <div className="flex items-center gap-2 h-9 max-lg:h-11 pl-2.5 pr-0.5 rounded-[7px] border border-line-strong bg-surface-sunken focus-within:border-accent">
                      <Search className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                      <input
                        type="text"
                        value={outlinerSearch}
                        onChange={(e) => setOutlinerSearch(e.target.value)}
                        placeholder="Tìm nhóm, chi tiết..."
                        aria-label="Tìm nhóm, chi tiết"
                        className="w-full h-full min-w-0 bg-transparent text-xs outline-none text-ink"
                      />
                      {outlinerSearch && (
                        <button
                          type="button"
                          onClick={() => setOutlinerSearch("")}
                          aria-label="Xóa chữ đang tìm"
                          className="w-6 h-6 max-lg:w-9 max-lg:h-9 shrink-0 inline-flex items-center justify-center text-ink-muted hover:text-ink"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {!showMeasureList && !showMarkupsDrawer && partsDrawerTab !== "layer" && !(compactScreen && listActions) && (
                    <SpecViewSwitch inList value={specView} onChange={setSpecView} tagged={taggedGroupIds.length || taggedPartUuids.length} total={allGroups.length} />
                  )}
                </div>

                <div ref={outlinerRef} className="flex-1 min-h-0 overflow-y-auto divide-y divide-line">
                  {showMarkupsDrawer ? (
                    savedMarkups.length === 0 ? (
                      <div className="p-6 text-center text-xs text-ink-muted space-y-2">
                        <p>Chưa có ghi chú nào được lưu.</p>
                        <button
                          type="button"
                          onClick={startNewMarkupSession}
                          className="btn btn-main"
                        >
                          Vẽ ghi chú (M)
                        </button>
                      </div>
                    ) : (
                      savedMarkups.map((mk) => (
                        <div
                          key={mk.id}
                          className={`p-2.5 flex items-center justify-between gap-2 text-xs ${
                            activePassiveMarkupId === mk.id ? "bg-danger-soft/50" : "hover:bg-surface-subtle"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleRestoreSavedMarkup(mk)}
                            className="flex-1 text-left font-medium truncate"
                          >
                            {mk.name}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleEditSavedMarkup(mk)}
                              className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-accent"
                              title="Chỉnh sửa ghi chú"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSavedMarkup(mk.id)}
                              className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-danger"
                              title="Xóa ghi chú"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )
                  ) : showMeasureList ? (
                    measurements.length === 0 ? (
                      <div className="p-6 text-center text-xs text-ink-muted">
                        Chưa có đường đo nào. Chọn công cụ <strong>Đo</strong> ở thanh trái để đo 2 điểm.
                      </div>
                    ) : (
                      measurements.map((m, idx) => {
                        const totalStr = formatLength(m.rawDistance, sourceScale, displayUnit);
                        return (
                          <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <span className="tabular-nums font-bold text-danger mr-1.5">#{idx + 1}</span>
                              <span className="tabular-nums font-semibold">{totalStr}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopy(totalStr, m.id)}
                                className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-accent"
                                title="Sao chép"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMeasurement(m.id)}
                                className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded text-ink-muted hover:text-danger"
                                title="Xóa"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )
                  ) : partsDrawerTab === "layer" ? (
                    layerRows
                      .filter((l) => (l.name || NO_LAYER_LABEL).toLowerCase().includes(outlinerSearch.trim().toLowerCase()))
                      .map((l) => {
                        const label = l.name || NO_LAYER_LABEL;
                        const isHidden = l.uuids.every((u) => hiddenUuidSet.has(u));
                        const isSel = l.uuids.every((u) => selectedPartUuidSet.has(u));
                        const isOnly = isolated?.name === label;
                        return (
                          <div key={l.name} data-picked={isSel} className={`pl-4 pr-2 py-2.5 flex items-center justify-between gap-1 text-xs transition-colors ${isHidden ? "opacity-60" : ""} ${isSel ? "bg-accent-soft text-ink" : "hover:bg-surface-subtle"}`}>
                            <button type="button" onClick={() => selectUuidsFromList(l.uuids)} className="flex-1 min-w-0 text-left max-lg:min-h-10">
                              <div className="font-medium text-[13.5px] truncate" title={label}>{label}</div>
                              <div className={`text-xs tabular-nums mt-0.5 ${isSel ? "text-ink-secondary" : "text-ink-muted"}`}>{l.uuids.length} chi tiết</div>
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleUuidsHidden(l.uuids)}
                                className={`w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${isHidden ? "text-warning" : "text-ink-muted hover:text-ink"}`}
                                title={isHidden ? "Hiện layer này" : "Ẩn layer này"}
                                aria-label={isHidden ? "Hiện layer này" : "Ẩn layer này"}
                                aria-pressed={isHidden}
                              >
                                {isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => isolateFromList(l.uuids, label)}
                                className={`w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${isOnly ? "text-accent" : "text-ink-muted hover:text-ink"}`}
                                title={isOnly ? "Quay lại như cũ" : "Chỉ hiện layer này"}
                                aria-label={isOnly ? "Quay lại như cũ" : "Chỉ hiện layer này"}
                                aria-pressed={isOnly}
                              >
                                <ScanEye className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                  ) : (partsDrawerTab === "group"
                      ? outlinerRows.length === 0
                      : !parts.some((p) => inOutliner(p.name, taggedUuidSet.has(p.uuid)))) ? (
                    <div className="px-4 py-6 text-center text-xs text-ink-secondary space-y-3">
                      <p className="text-pretty">
                        {outlinerSearch.trim()
                          ? `Không có ${partsDrawerTab === "group" ? "nhóm" : "chi tiết"} nào tên “${outlinerSearch.trim()}”.`
                          : specView === "untagged"
                          ? "Mọi khối đã gắn quy cách xong."
                          : "Chưa có khối nào ở mục này."}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOutlinerSearch("");
                          setSpecView("all");
                        }}
                        className="btn btn-line"
                      >
                        Hiện hết danh sách
                      </button>
                    </div>
                  ) : partsDrawerTab === "group" ? (
                    outlinerRows.map(({ node, info: grp, depth, inside }) => {
                      const isHidden = grp.meshUuids.every((u) => hiddenUuidSet.has(u));
                      const isSel = grp.meshUuids.every((u) => selectedPartUuidSet.has(u));
                      const isOpen = node.id === openGroupId;
                      const expanded = expandedIds.has(node.id);
                      const isOnly = isIsolated(grp.meshUuids);
                      const tag = getGroupSpec(grp);
                      return (
                        <div
                          key={grp.id}
                          data-picked={isSel}
                          style={{ paddingLeft: 4 + Math.min(depth, 8) * 10 }}
                          className={`[content-visibility:auto] [contain-intrinsic-size:auto_58px] pr-2 py-2.5 flex items-center justify-between gap-1 text-xs transition-colors ${isHidden ? "opacity-60" : ""} ${
                            isSel ? "bg-accent-soft text-ink" : isOpen ? "bg-surface-subtle" : "hover:bg-surface-subtle"
                          }`}
                        >
                          {node.children && !inside ? (
                            <button
                              type="button"
                              onClick={() => toggleExpanded(node.id)}
                              className="w-6 h-7 max-lg:w-8 max-lg:h-10 shrink-0 inline-flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-surface-hover"
                              aria-expanded={expanded}
                              aria-label={expanded ? `Thu gọn ${grp.name}` : `Xem bên trong ${grp.name}`}
                              title={expanded ? "Thu gọn" : "Xem bên trong nhóm"}
                            >
                              <ChevronRight className={`w-4 h-4 transition-transform ${expanded ? "rotate-90" : ""}`} />
                            </button>
                          ) : (
                            <span className="w-6 max-lg:w-8 shrink-0" />
                          )}
                          <button type="button" onClick={(e) => pickRow(node, e.shiftKey || e.ctrlKey || e.metaKey)} className="flex-1 min-w-0 text-left max-lg:min-h-10">
                            <div className="flex items-center gap-1.5 text-[13.5px]">
                              <span className={`truncate ${node.children ? "font-semibold" : "font-medium"}`} title={grp.name}>{grp.name}</span>
                              {node.children && (
                                <span className="shrink-0 rounded bg-surface-hover px-1.5 text-xs font-normal tabular-nums text-ink-secondary" title={`${grp.meshCount} chi tiết`}>
                                  {grp.meshCount}
                                </span>
                              )}
                            </div>
                            <div className={`text-xs tabular-nums truncate mt-0.5 ${isSel ? "text-ink-secondary" : "text-ink-muted"}`}>
                              {inside ? `Trong ${inside}` : formatWxHxD(grp.rawSize, sourceScale, displayUnit)}
                            </div>
                            {formatSpecSummary(tag) && (
                              <div className="text-xs text-success truncate mt-0.5" title={formatSpecSummary(tag)}>
                                {tag?.material || tag?.note}
                              </div>
                            )}
                          </button>
                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleUuidsHidden(grp.meshUuids)}
                              className={`w-[26px] h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${isHidden ? "text-warning" : "text-ink-muted hover:text-ink"}`}
                              title={isHidden ? "Hiện khối này" : "Ẩn khối này"}
                              aria-label={isHidden ? "Hiện khối này" : "Ẩn khối này"}
                              aria-pressed={isHidden}
                            >
                              {isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => isolateFromList(grp.meshUuids, grp.name)}
                              className={`w-[26px] h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${isOnly ? "text-accent" : "text-ink-muted hover:text-ink"}`}
                              title={isOnly ? "Quay lại như cũ" : "Chỉ hiện khối này"}
                              aria-label={isOnly ? "Quay lại như cũ" : "Chỉ hiện khối này"}
                              aria-pressed={isOnly}
                            >
                              <ScanEye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openSpecEditorForGroup(grp)}
                              className={`w-[26px] h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${tag ? "text-success" : "text-ink-muted hover:text-ink"}`}
                              title={tag ? "Sửa quy cách" : "Gắn quy cách"}
                              aria-label={tag ? "Sửa quy cách" : "Gắn quy cách"}
                            >
                              <Tag className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                pickRow(node, false);
                                focusCameraOnPartUuids(grp.meshUuids);
                              }}
                              className="w-[26px] h-7 max-lg:w-9 max-lg:h-9 inline-flex max-lg:hidden items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-surface-hover"
                              title="Đưa góc nhìn tới đây"
                              aria-label="Đưa góc nhìn tới đây"
                            >
                              <Crosshair className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    parts
                      .filter(
                        (p) =>
                          !outlinerSearch.trim() ||
                          p.name.toLowerCase().includes(outlinerSearch.trim().toLowerCase())
                      )
                      .filter((p) => specView === "all" || (specView === "tagged") === taggedUuidSet.has(p.uuid))
                      .map((part) => {
                        const isHidden = hiddenUuidSet.has(part.uuid);
                        const isSel = selectedPartUuidSet.has(part.uuid);
                        const tag = getPartSpec(part.uuid);
                        return (
                          <div
                            key={part.uuid}
                            data-picked={isSel}
                            className={`[content-visibility:auto] [contain-intrinsic-size:auto_58px] pl-4 pr-2 py-2.5 flex items-center justify-between gap-1 text-xs transition-colors ${isHidden ? "opacity-60" : ""} ${
                              isSel ? "bg-accent-soft text-ink" : "hover:bg-surface-subtle"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => handleSelectPartFromList(part, false, e.shiftKey)}
                              className="flex-1 min-w-0 text-left max-lg:min-h-10"
                            >
                              <div className="font-medium text-[13.5px] truncate" title={part.name}>{part.name}</div>
                              <div className={`text-xs tabular-nums truncate mt-0.5 ${isSel ? "text-ink-secondary" : "text-ink-muted"}`}>
                                {formatWxHxD(part.rawSize, sourceScale, displayUnit)}
                              </div>
                              {formatSpecSummary(tag) && (
                                <div className="text-xs text-success truncate mt-0.5" title={formatSpecSummary(tag)}>
                                  {tag?.material || tag?.note}
                                </div>
                              )}
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleUuidsHidden([part.uuid])}
                                className={`w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${isHidden ? "text-warning" : "text-ink-muted hover:text-ink"}`}
                                title={isHidden ? "Hiện khối này" : "Ẩn khối này"}
                                aria-label={isHidden ? "Hiện khối này" : "Ẩn khối này"}
                                aria-pressed={isHidden}
                              >
                                {isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => isolateFromList([part.uuid], part.name)}
                                className={`w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${isIsolated([part.uuid]) ? "text-accent" : "text-ink-muted hover:text-ink"}`}
                                title={isIsolated([part.uuid]) ? "Quay lại như cũ" : "Chỉ hiện khối này"}
                                aria-label={isIsolated([part.uuid]) ? "Quay lại như cũ" : "Chỉ hiện khối này"}
                                aria-pressed={isIsolated([part.uuid])}
                              >
                                <ScanEye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openSpecEditorForPart(part)}
                                className={`w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded hover:bg-surface-hover ${
                                  tag ? "text-success" : "text-ink-muted hover:text-ink"
                                }`}
                                title={tag ? "Sửa quy cách" : "Gắn quy cách"}
                                aria-label={tag ? "Sửa quy cách" : "Gắn quy cách"}
                              >
                                <Tag className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSelectPartFromList(part, true)}
                                className="w-7 h-7 max-lg:w-9 max-lg:h-9 inline-flex items-center justify-center rounded text-ink-muted hover:text-ink hover:bg-surface-hover"
                                title="Đưa góc nhìn tới đây"
                                aria-label="Đưa góc nhìn tới đây"
                              >
                                <Crosshair className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>

                {listActions && (
                  <div className="shrink-0 border-t border-line px-3 py-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="mr-auto text-ink-secondary">Đã chọn {selectedNodes.length} khối</span>
                    {canGroup && (
                      <button type="button" onClick={() => handleGroupSelection()} className="btn btn-sm btn-line" title="Group (Ctrl+G)">
                        <Group />
                        Gộp nhóm
                      </button>
                    )}
                    {selectedContainers.length > 0 && (
                      <button type="button" onClick={() => ungroupSelection()} className="btn btn-sm btn-line" title="Ungroup (Ctrl+Shift+G)">
                        <Ungroup />
                        Tách nhóm
                      </button>
                    )}
                    {canMoveOut && (
                      <button type="button" onClick={handleMoveOut} className="btn btn-sm btn-line" title="Lấy khối này ra khỏi nhóm đang chứa nó">
                        <LogOut />
                        Đưa ra ngoài
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Orthographic 2D Part Selector & PDF BVKT Export Dialog (solid surface, zero backdrop-blur) */}
      {showOrthoModal && overallRawSize && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 max-sm:p-2 max-sm:pt-11"
          role="dialog"
          aria-modal="true"
          aria-label="Xuất Bản vẽ"
          onClick={() => !exportingOrtho && setShowOrthoModal(false)}
        >
          <div
            ref={orthoDialogRef}
            className={`w-full max-w-[720px] rounded-[14px] border shadow-modal flex flex-col max-h-[90dvh] max-sm:max-h-full overflow-hidden ${surfaceCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 max-sm:px-4 pt-4 max-sm:pt-3 pb-3 border-b border-line space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="min-w-0">
                    <h3 className="text-[18px] font-semibold leading-tight tracking-[-0.01em]">
                      {
                        {
                          cad: "Bản vẽ AutoCAD",
                          bvkt: "Xuất bản vẽ kỹ thuật (BVKT)",
                        }[exportModalTab]
                      }
                    </h3>
                    <p className={`text-xs mt-0.5 text-pretty ${mutedTextCls}`}>
                      {
                        {
                          cad: "Bộ bản vẽ nét vector có khung tên, kích thước và mặt cắt. Tải DXF hoặc PDF",
                          bvkt: `File PDF hoặc PNG khổ A4 · Đơn vị ghi trên bản vẽ: ${displayUnit}`,
                        }[exportModalTab]
                      }
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={exportingOrtho}
                  onClick={() => setShowOrthoModal(false)}
                  className={`shrink-0 w-8 h-8 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-lg transition-tactile ${mutedTextCls} hover:bg-surface-subtle hover:text-ink`}
                  title="Đóng"
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Bản vẽ nhanh A4 hoặc bộ bản vẽ AutoCAD */}
              <div className="seg [&>button]:flex-1">
                <button
                  type="button"
                  onClick={() => setExportModalTab("bvkt")}
                  className={`flex items-center justify-center gap-1.5 ${exportModalTab === "bvkt" ? PICKED : ""}`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="max-sm:hidden">Bản vẽ nhanh</span>
                  <span className="sm:hidden">Nhanh</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportModalTab("cad");
                    preferFullSetForCad(
                      orthoUnitMode === "group" ? orthoSelectedGroupIds.length : orthoSelectedPartUuids.length
                    );
                  }}
                  className={`flex items-center justify-center gap-1.5 ${exportModalTab === "cad" ? PICKED : ""}`}
                >
                  <DraftingCompass className="w-3.5 h-3.5" />
                  <span className="max-sm:hidden">Bản vẽ</span>AutoCAD
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 max-sm:p-4 space-y-5">
              {/* Step 1: Overall Booth & Group/Part Selection */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[14.5px] font-semibold text-ink">
                    1. Chọn phần cần xuất
                  </div>

                  {/* Mode Switcher: By Group (Default) vs Leaf Mesh */}
                  <div className="seg">
                    <button
                      type="button"
                      onClick={() => setOrthoUnitMode("group")}
                      className={orthoUnitMode === "group" ? PICKED : ""}
                    >
                      Theo nhóm ({allGroups.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrthoUnitMode("mesh")}
                      className={orthoUnitMode === "mesh" ? PICKED : ""}
                    >
                      Từng chi tiết ({parts.length})
                    </button>
                  </div>
                </div>

                <label
                  className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-[10px] border px-3.5 py-2.5 cursor-pointer transition-tactile ${
                    orthoIncludeOverall
                      ? "border-accent-border bg-accent-soft"
                      : "border-line hover:bg-surface-subtle"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={orthoIncludeOverall}
                      onChange={(e) => setOrthoIncludeOverall(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--accent-primary)] cursor-pointer"
                    />
                    <span className="text-sm font-semibold whitespace-nowrap">
                      Cả mô hình
                    </span>
                  </div>
                  <span className="tabular-nums text-xs font-semibold text-ink-secondary shrink-0 max-sm:basis-full max-sm:pl-[26px]">
                    {formatWxHxD(overallRawSize, sourceScale, displayUnit)}
                  </span>
                </label>

                {(orthoIncludeOverall || exportModalTab === "cad") && hiddenInExport > 0 && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-ink">
                    <span>Đang ẩn {hiddenInExport} chi tiết. {exportModalTab === "cad" ? "Bản vẽ sẽ không có các khối này." : 'Hình "Cả mô hình" sẽ thiếu các phần này.'}</span>
                    <button type="button" onClick={() => applyHiddenPartUuids([])} className="font-semibold text-accent hover:underline">
                      Hiện tất cả
                    </button>
                  </div>
                )}

                {/* Group Picker (Default) OR Leaf Mesh Picker */}
                {(orthoUnitMode === "group" ? allGroups.length > 0 : parts.length > 0) && (
                  <div
                    className={`rounded-[10px] border overflow-hidden ${
                      "border-line"
                    }`}
                  >
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-surface-subtle border-line`}
                    >
                      <div className="relative flex-1 min-w-[160px] max-lg:basis-full">
                        <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={orthoPartSearch}
                          onChange={(e) => setOrthoPartSearch(e.target.value)}
                          placeholder={
                            orthoUnitMode === "group"
                              ? `Tìm trong ${allGroups.length} nhóm...`
                              : `Tìm trong ${parts.length} chi tiết lẻ...`
                          }
                          className={`field !pl-9`}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {(orthoUnitMode === "group" ? exportGroupIds : taggedPartUuids).length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (orthoUnitMode === "group") setOrthoSelectedGroupIds(exportGroupIds);
                              else setOrthoSelectedPartUuids(taggedPartUuids);
                            }}
                            className="btn btn-sm btn-bare"
                          >
                            Đã gắn quy cách ({(orthoUnitMode === "group" ? exportGroupIds : taggedPartUuids).length})
                          </button>
                        )}
                        {orthoUnitMode === "group" && selectedCompleteGroups.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setOrthoIncludeOverall(false);
                              setOrthoSelectedGroupIds(selectedCompleteGroups.map((g) => g.id));
                              setOrthoGroupParts(false);
                            }}
                            className="btn btn-sm btn-bare"
                          >
                            {selectedCompleteGroups.length === 1
                              ? "Chỉ nhóm đang chọn"
                              : `Chỉ ${selectedCompleteGroups.length} nhóm đang chọn`}
                          </button>
                        )}
                        {orthoUnitMode === "mesh" && selectedPartUuids.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setOrthoIncludeOverall(false);
                              setOrthoSelectedPartUuids([...selectedPartUuids]);
                              setOrthoGroupParts(selectedPartUuids.length >= 2);
                            }}
                            className="btn btn-sm btn-bare"
                          >
                            {selectedPartUuids.length === 1
                              ? "Chỉ chi tiết đang chọn"
                              : `Chỉ ${selectedPartUuids.length} chi tiết đang chọn`}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            orthoUnitMode === "group"
                              ? setOrthoSelectedGroupIds(filteredOrthoGroups.filter((g) => !g.inside).map((g) => g.info.id))
                              : setOrthoSelectedPartUuids(filteredOrthoParts.map((p) => p.uuid))
                          }
                          className="btn btn-sm btn-bare"
                        >
                          Chọn tất cả
                        </button>
                        {activeOrthoSelectionCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              orthoUnitMode === "group"
                                ? setOrthoSelectedGroupIds([])
                                : setOrthoSelectedPartUuids([])
                            }
                            className="btn btn-sm btn-stop"
                          >
                            Bỏ chọn ({activeOrthoSelectionCount})
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="max-h-56 max-sm:max-h-[38dvh] overflow-y-auto divide-y divide-line">
                      {orthoUnitMode === "group" ? (
                        <>
                          {filteredOrthoGroups.map(({ info: grp, inside }) => {
                            const checked = orthoSelectedGroupIds.includes(grp.id);
                            const isCurrentlySelected = selectedCompleteGroups.some(
                              (sg) => sg.id === grp.id
                            );
                            const isRenaming =
                              renamingTarget?.source === "ortho" &&
                              renamingTarget.kind === "group" &&
                              renamingTarget.id === grp.id;
                            return (
                              <div
                                key={grp.id}
                                className={`flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs transition-tactile ${
                                  checked
                                    ? "bg-accent-soft"
                                    : "hover:bg-surface-subtle"
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleOrthoGroupId(grp.id)}
                                    aria-label={`Xuất ${grp.name}`}
                                    className="w-4 h-4 rounded accent-[var(--accent-primary)] shrink-0 cursor-pointer"
                                  />
                                  {isRenaming ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        commitRename();
                                      }}
                                      className="flex-1 flex items-center gap-1 min-w-0"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        value={renameDraft}
                                        onFocus={(e) => e.currentTarget.select()}
                                        onChange={(e) => setRenameDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Escape") {
                                            e.stopPropagation();
                                            cancelRename();
                                          }
                                        }}
                                        className="flex-1 min-w-0 px-2 py-0.5 text-xs rounded border border-accent bg-canvas text-ink outline-none"
                                      />
                                      <button
                                        type="submit"
                                        className="p-1 rounded bg-success hover:opacity-90 text-on-success shrink-0"
                                        title="Lưu tên mới"
                                      >
                                        <Check className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={cancelRename}
                                        className={`p-1 rounded shrink-0 ${mutedTextCls} hover:text-danger`}
                                        title="Hủy"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </form>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => toggleOrthoGroupId(grp.id)}
                                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer max-lg:min-h-10"
                                      title={grp.name}
                                    >
                                      <span className="min-w-0 font-medium">
                                        <span className="block truncate">{grp.name}</span>
                                        {inside && <span className={`block truncate text-xs font-normal ${mutedTextCls}`}>Trong {inside}</span>}
                                        <span className={`sm:hidden block tabular-nums text-xs font-normal ${mutedTextCls}`}>
                                          {formatWxHxD(grp.rawSize, sourceScale, displayUnit)}
                                        </span>
                                      </span>
                                      {grp.isCustom && (
                                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-surface-hover text-ink-secondary shrink-0">
                                          Tự nhóm
                                        </span>
                                      )}
                                      {(() => {
                                        const tag = getGroupSpec(grp);
                                        const sum = formatSpecSummary(tag);
                                        if (!sum) return null;
                                        return (
                                          <span
                                            className="max-sm:hidden px-1.5 py-0.5 text-xs font-semibold rounded bg-success-soft text-success truncate max-w-[130px] shrink-0"
                                            title={`Quy cách: ${sum}`}
                                          >
                                            {tag?.material || "Có QC"}
                                          </span>
                                        );
                                      })()}
                                      {grp.meshCount > 1 && (
                                        <span className={`hidden sm:inline text-xs tabular-nums shrink-0 ${mutedTextCls}`}>
                                          ({grp.meshCount} chi tiết)
                                        </span>
                                      )}
                                      {isCurrentlySelected && (
                                        <span className="px-1.5 py-0.5 text-xs font-semibold rounded bg-warning-soft text-warning shrink-0">
                                          Đang chọn
                                        </span>
                                      )}
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`hidden sm:inline tabular-nums text-xs ${mutedTextCls}`}
                                  >
                                    {formatWxHxD(grp.rawSize, sourceScale, displayUnit)}
                                  </span>
                                  {!isRenaming && (
                                    <button
                                      type="button"
                                      onClick={() => startRename("group", grp.id, grp.name, "ortho")}
                                      className={`w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded hover:bg-accent-soft ${mutedTextCls} hover:text-accent transition-tactile`}
                                      title="Đổi tên nhóm"
                                      aria-label={`Đổi tên ${grp.name}`}
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          {filteredOrthoGroups.length === 0 && (
                            <div className={`px-4 py-6 text-center text-xs ${mutedTextCls}`}>
                              Không tìm thấy nhóm nào khớp với "{orthoPartSearch}".
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          {filteredOrthoParts.map((part) => {
                            const checked = orthoSelectedPartUuids.includes(part.uuid);
                            const isCurrentlyInspected = selectedPartUuids.includes(part.uuid);
                            const isRenaming =
                              renamingTarget?.source === "ortho" &&
                              renamingTarget.kind === "part" &&
                              renamingTarget.id === part.uuid;
                            return (
                              <div
                                key={part.uuid}
                                className={`flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs transition-tactile ${
                                  checked
                                    ? "bg-accent-soft"
                                    : "hover:bg-surface-subtle"
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleOrthoPartUuid(part.uuid)}
                                    className="w-4 h-4 rounded accent-[var(--accent-primary)] shrink-0 cursor-pointer"
                                  />
                                  {isRenaming ? (
                                    <form
                                      onSubmit={(e) => {
                                        e.preventDefault();
                                        commitRename();
                                      }}
                                      className="flex-1 flex items-center gap-1 min-w-0"
                                    >
                                      <input
                                        type="text"
                                        autoFocus
                                        value={renameDraft}
                                        onFocus={(e) => e.currentTarget.select()}
                                        onChange={(e) => setRenameDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Escape") {
                                            e.stopPropagation();
                                            cancelRename();
                                          }
                                        }}
                                        className="flex-1 min-w-0 px-2 py-0.5 text-xs rounded border border-accent bg-canvas text-ink outline-none"
                                      />
                                      <button
                                        type="submit"
                                        className="p-1 rounded bg-success hover:opacity-90 text-on-success shrink-0"
                                        title="Lưu tên mới"
                                      >
                                        <Check className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={cancelRename}
                                        className={`p-1 rounded shrink-0 ${mutedTextCls} hover:text-danger`}
                                        title="Hủy"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </form>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => toggleOrthoPartUuid(part.uuid)}
                                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                                      title={part.name}
                                    >
                                      <span className="truncate font-medium">{part.name}</span>
                                      {isCurrentlyInspected && (
                                        <span className="px-1.5 py-0.5 text-xs font-semibold rounded bg-warning-soft text-warning shrink-0">
                                          Đang chọn
                                        </span>
                                      )}
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`tabular-nums text-xs ${mutedTextCls}`}
                                  >
                                    {formatWxHxD(part.rawSize, sourceScale, displayUnit)}
                                  </span>
                                  {!isRenaming && (
                                    <button
                                      type="button"
                                      onClick={() => startRename("part", part.uuid, part.name, "ortho")}
                                      className={`w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded hover:bg-accent-soft ${mutedTextCls} hover:text-accent transition-tactile`}
                                      title="Đổi tên chi tiết trước khi xuất BVKT"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          {filteredOrthoParts.length === 0 && (
                            <div className={`px-4 py-6 text-center text-xs ${mutedTextCls}`}>
                              Không tìm thấy chi tiết nào khớp với "{orthoPartSearch}".
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Separate vs Assembly Cluster Toggle when >= 2 Groups or >= 2 Meshes checked */}
                {activeOrthoSelectionCount >= 2 && (
                  <div
                    className={`rounded-[10px] border p-3 space-y-2.5 ${
                      "border-line bg-surface-subtle"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium">
                        Cách xuất {activeOrthoSelectionCount}{" "}
                        {orthoUnitMode === "group" ? "nhóm" : "chi tiết"} đã chọn:
                      </span>
                      <div
                        className="seg"
                      >
                        <button
                          type="button"
                          onClick={() => setOrthoGroupParts(false)}
                          className={!orthoGroupParts ? PICKED : ""}
                        >
                          {orthoUnitMode === "group"
                            ? "Mỗi nhóm 1 bản vẽ"
                            : "Tách riêng từng chi tiết"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setOrthoGroupParts(true)}
                          className={orthoGroupParts ? PICKED : ""}
                        >
                          Gộp chung 1 cụm
                        </button>
                      </div>
                    </div>

                    {orthoGroupParts && (
                      <div className="flex items-center gap-2">
                        <span className={`text-xs shrink-0 ${mutedTextCls}`}>Tên cụm:</span>
                        <input
                          type="text"
                          value={orthoClusterName}
                          onChange={(e) => setOrthoClusterName(e.target.value)}
                          placeholder="VD: Cụm Quầy Lễ Tân"
                          className={`flex-1 px-2.5 py-1.5 text-xs rounded-md border outline-none bg-surface-sunken border-line-strong text-ink`}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bước 2: thiết lập của từng loại bản vẽ */}
              {exportModalTab === "cad" ? (
                <div className="space-y-2.5">
                  <div className="text-[14.5px] font-semibold text-ink">2. Bộ bản vẽ sẽ có</div>
                  <ul className="rounded-[10px] border border-line divide-y divide-line text-[13px] text-ink-secondary [&>li]:px-3.5 [&>li]:py-2.5">
                    {orthoIncludeOverall && (
                      <li>
                        <strong className="font-semibold text-ink">1 tờ tổng thể:</strong> mặt đứng, mặt bằng, mặt bên, hình trục đo đánh số và bảng kê vật liệu
                      </li>
                    )}
                    {orthoTargetCount - (orthoIncludeOverall ? 1 : 0) > 0 && (
                      <li>
                        <strong className="font-semibold text-ink">
                          {orthoTargetCount - (orthoIncludeOverall ? 1 : 0)} tờ chi tiết:
                        </strong>{" "}
                        hình chiếu, nét khuất, mặt cắt A-A, đủ kích thước. Hạng mục giống hệt nhau được gộp một tờ và ghi số lượng
                      </li>
                    )}
                    <li>Khung tên gọn một hàng ở đáy tờ. Khổ giấy, tỷ lệ và chữ trong khung tên chỉnh ở màn hình sau</li>
                  </ul>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="text-[14.5px] font-semibold text-ink">
                    2. Dàn trang bản vẽ A4 ngang
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setOrthoLayoutMode("combined2x2")}
                      className={`rounded-[10px] border p-3 text-left transition-tactile ${
                        orthoLayoutMode === "combined2x2"
                          ? "border-accent-border bg-accent-soft"
                          : "border-line hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="text-xs font-semibold">1 trang 2×2 / hạng mục (Gọn)</div>
                      <div className={`text-xs mt-0.5 ${mutedTextCls}`}>
                        Gộp Mặt bằng, Mặt đứng, Trái & Phải vào 1 tờ A4 ngang
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setOrthoLayoutMode("separate4")}
                      className={`rounded-[10px] border p-3 text-left transition-tactile ${
                        orthoLayoutMode === "separate4"
                          ? "border-accent-border bg-accent-soft"
                          : "border-line hover:bg-surface-subtle"
                      }`}
                    >
                      <div className="text-xs font-semibold">4 trang rời / hạng mục (Chi tiết)</div>
                      <div className={`text-xs mt-0.5 ${mutedTextCls}`}>
                        Mỗi mặt chiếu dàn riêng 1 tờ A4 ngang lớn dễ đọc ở xưởng
                      </div>
                    </button>
                  </div>

                  <label className="flex items-center gap-2 text-xs cursor-pointer pt-1 max-lg:min-h-10">
                    <input
                      type="checkbox"
                      checked={orthoIncludeCover}
                      onChange={(e) => setOrthoIncludeCover(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--accent-primary)] cursor-pointer"
                    />
                    <span>
                      Kèm <strong>Trang 1: Mục lục BVKT & Bảng tổng hợp kích thước</strong> khi xuất PDF
                    </span>
                  </label>
                </div>
              )}
            </div>

            {toast && (
              <div
                role="alert"
                className="border-t border-bar-line bg-bar px-5 py-2.5 text-[13px] font-medium text-bar-ink text-pretty max-sm:px-4"
              >
                {toast}
              </div>
            )}

            {/* Modal Footer */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 max-sm:gap-2 px-5 max-sm:px-4 py-3.5 max-sm:py-3 border-t ${
                "border-line bg-surface"
              }`}
            >
              <div className={`text-xs ${mutedTextCls}`}>
                {orthoTargetCount === 0 ? (
                  <span className="text-danger font-medium">Chưa chọn phần nào để xuất</span>
                ) : exportModalTab === "cad" ? (
                  <span>
                    Đã chọn <strong className="text-ink">{orthoTargetCount}</strong> hạng mục
                  </span>
                ) : (
                  <span>
                    Đã chọn <strong className="text-ink">{orthoTargetCount}</strong> hạng mục ·{" "}
                    <strong className="tabular-nums text-ink">{orthoExpectedPdfPages}</strong> trang PDF A4
                  </span>
                )}
              </div>

              {exportModalTab === "cad" ? (
                <button
                  type="button"
                  disabled={orthoTargetCount === 0}
                  onClick={handleOpenCadStudio}
                  className="btn btn-main ml-auto max-sm:w-full"
                >
                  <DraftingCompass />
                  Dàn bản vẽ
                </button>
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-2 ml-auto max-sm:w-full max-sm:[&>button]:grow">
                  <button
                    type="button"
                    disabled={orthoTargetCount === 0 || exportingOrtho}
                    onClick={handleOpenBvktPreview}
                    className="btn btn-main sm:order-last max-sm:basis-full"
                    title="Xem trước toàn bộ bản vẽ, chỉnh sửa tên/quy cách/kích thước và đặt ghi chú trực tiếp trước khi xuất"
                  >
                    {exportingOrtho ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Đang dựng bản xem trước...
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Xem và chỉnh sửa ({orthoExpectedPdfPages} trang)
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={orthoTargetCount === 0 || exportingOrtho}
                    onClick={() => handleRunOrthoExport("png")}
                    className="btn btn-line"
                    title="Tải nhanh ảnh PNG 4 mặt chiếu (2×2) của hạng mục đầu tiên"
                  >
                    <Download />
                    PNG nhanh
                  </button>

                  {onAddTechDrawings && (
                    <button
                      type="button"
                      disabled={orthoTargetCount === 0 || exportingOrtho}
                      onClick={() => handleRunOrthoExport("insertApp")}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-accent-soft text-accent hover:opacity-90 border border-accent-border transition-tactile disabled:opacity-45 whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      Chèn vào BVKT ({orthoExpectedSheets})
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={orthoTargetCount === 0 || exportingOrtho}
                    onClick={() => handleRunOrthoExport("pdf")}
                    className="btn btn-line"
                    title="Xuất ngay file PDF BVKT mà không cần chỉnh sửa thêm"
                  >
                    <FileDown />
                    Xuất PDF nhanh
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* 3D Production Specification Tagging Workbench (100% opaque surface, zero backdrop-blur) */}
      {specEditorTarget && (() => {
        const livePreview = formatSpecSummary(specDraft);
        const isExistingTagged = specEditorTarget.keys.some((k) => Boolean(specMap[k]));
        const sidebarBg = "bg-surface-subtle border-line";
        const dividerCls = "border-line divide-line";
        
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 max-sm:p-2 max-sm:pt-11"
            role="dialog"
            aria-modal="true"
            aria-labelledby="spec-editor-title"
            onClick={() => {
              if (!confirmDropSpec) requestCloseSpecEditor();
            }}
          >
            <div
              ref={specDialogRef}
              className="w-full max-w-[940px] rounded-[14px] border border-line bg-surface text-ink shadow-modal overflow-hidden flex flex-col max-h-[90dvh] max-sm:max-h-full"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Clean Header */}
              <div className="flex items-center justify-between gap-4 px-6 max-lg:px-4 py-4 max-lg:py-3 border-b border-line bg-surface shrink-0">
                <div className="min-w-0">
                  <h3 id="spec-editor-title" className="text-[18px] font-semibold tracking-[-0.01em] truncate text-ink">
                    Gắn quy cách sản xuất
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-1 text-ink-muted">
                    <span className="text-ink font-medium">
                      {specEditorTarget.title}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{specEditorTarget.sizeText}</span>
                    {specEditorTarget.keys.length > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Áp dụng đồng loạt {specEditorTarget.keys.length} khối</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={requestCloseSpecEditor}
                  className="w-9 h-9 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-tactile shrink-0"
                  title="Đóng (Esc)"
                  aria-label="Đóng bảng gắn quy cách"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Two-Column Workbench Body */}
              {/* Màn hình hẹp: cả hộp cuộn chung một dải, không có vùng cuộn nhỏ lồng bên trong */}
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
                {/* LEFT PANE: 6-Category Production Spec Library */}
                <aside
                  className={`lg:col-span-5 flex flex-col lg:min-h-0 border-b lg:border-b-0 lg:border-r ${sidebarBg}`}
                >
                  {/* Search Input */}
                  <div className="px-4 pt-3.5 pb-2.5 shrink-0">
                    <div className="relative">
                      <Search
                        className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${mutedTextCls}`}
                      />
                      <input
                        type="text"
                        value={specPresetSearch}
                        onChange={(e) => setSpecPresetSearch(e.target.value)}
                        placeholder="Tìm: MDF, formex, khung sắt, mockup, LED..."
                        aria-label="Tìm mẫu quy cách"
                        className="field !pl-9 !pr-9"
                      />
                      {specPresetSearch && (
                        <button
                          type="button"
                          onClick={() => setSpecPresetSearch("")}
                          className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded ${mutedTextCls} hover:text-ink`}
                          title="Xóa tìm kiếm"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 6-Category Filter Grid */}
                  {!specPresetSearch.trim() && (
                    <div className={`px-4 pb-3 border-b shrink-0 ${dividerCls}`}>
                      <div className="grid grid-cols-3 lg:grid-cols-2 gap-1.5">
                        {PRODUCTION_SPEC_CATEGORIES.map((cat) => {
                          const isActive = specCategoryFilter === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handlePickSpecCategory(cat.id)}
                              aria-pressed={isActive}
                              className={`text-left px-3 h-9 max-lg:h-11 rounded-[7px] text-[13.5px] transition-colors truncate whitespace-nowrap ${
                                isActive
                                  ? "bg-bar text-bar-ink font-semibold"
                                  : "bg-surface text-ink-secondary hover:text-ink hover:bg-surface-hover border border-line"
                              }`}
                              title={cat.title}
                            >
                              <span className={`max-lg:hidden tabular-nums mr-1.5 ${isActive ? "text-bar-ink-muted" : mutedTextCls}`}>
                                {cat.code}.
                              </span>
                              {cat.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Category Heading / Search Result Count */}
                  <div className={`px-4 py-2.5 border-b text-xs font-medium shrink-0 flex items-center justify-between gap-2 ${dividerCls} ${mutedTextCls}`}>
                    <span className="truncate">
                      {specPresetSearch.trim()
                        ? `Kết quả phù hợp (${filteredSpecPresets.length})`
                        : PRODUCTION_SPEC_CATEGORIES.find((c) => c.id === specCategoryFilter)?.title}
                    </span>
                    <span className="tabular-nums shrink-0">
                      {filteredSpecPresets.length} mẫu
                    </span>
                  </div>

                  {/* Scrollable Preset List (flat hairline rows, zero nested card clutter) */}
                  <div className={`flex-1 lg:min-h-0 lg:overflow-y-auto divide-y ${dividerCls}`}>
                    {filteredSpecPresets.length === 0 ? (
                      <div className={`px-4 py-6 text-center text-xs leading-relaxed ${mutedTextCls}`}>
                        {specPresetSearch.trim()
                          ? "Không tìm thấy mẫu quy cách khớp từ khóa. Bạn có thể nhập trực tiếp ở ô mô tả."
                          : "Chưa có mẫu riêng. Gõ quy cách vào ô mô tả, rồi bấm Lưu thành mẫu để lần sau dùng lại."}
                      </div>
                    ) : (
                      filteredSpecPresets.map((preset) => {
                        const isSelected = activePresetId === preset.id;
                        const isOwn = preset.category === "custom";

                        return (
                          <div key={preset.id} className="relative">
                          <button
                            type="button"
                            onClick={() => handleApplySpecPreset(preset)}
                            className={`w-full text-left ${isOwn ? "pr-12" : ""} px-4 py-3 transition-colors group ${
                              isSelected ? "bg-accent-soft" : "hover:bg-surface-hover"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[13.5px] font-semibold leading-snug ${
                                  isSelected ? "text-accent" : "text-ink"
                                }`}
                              >
                                {preset.title}
                              </span>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                              )}
                            </div>
                            {!isOwn && (
                              <p className={`text-xs mt-1 leading-relaxed ${isSelected ? "text-ink-secondary" : mutedTextCls}`}>
                                {preset.summary}
                              </p>
                            )}
                          </button>
                          {isOwn && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomSpec(preset.id)}
                              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded text-ink-muted hover:text-danger hover:bg-danger-soft"
                              title="Xóa mẫu này"
                              aria-label={`Xóa mẫu ${preset.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </aside>

                {/* RIGHT PANE: Detailed Specification Form */}
                <form
                  id="booth3d-spec-editor-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveSpecEditor();
                  }}
                  className="lg:col-span-7 flex-1 lg:min-h-0 lg:overflow-y-auto px-6 max-lg:px-4 py-5 space-y-4 text-xs"
                >
                  {/* Editable Block / Part Name (replaces Category dropdown) */}
                  <div className="space-y-1.5">
                    <label htmlFor="booth3d-spec-name" className="text-[13.5px] font-semibold block">Tên khối</label>
                    <input
                      id="booth3d-spec-name"
                      type="text"
                      value={specTargetNameDraft}
                      disabled={specEditorTarget.keys.length > 1}
                      onChange={(e) => setSpecTargetNameDraft(e.target.value)}
                      placeholder="VD: Khối 01, Tủ quầy lễ tân, Vách backdrop..."
                      className="field"
                    />
                  </div>

                  {/* Unified Production Specification Description */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 min-h-6">
                      <label htmlFor="booth3d-spec-text" className="text-[13.5px] font-semibold block">Mô tả quy cách sản xuất</label>
                      {specDraft.category === "custom" && draftText !== "" && !draftAlreadyPreset && (
                        <button
                          type="button"
                          onClick={handleSaveCustomSpec}
                          className="btn btn-sm btn-bare !text-accent"
                        >
                          Lưu thành mẫu
                        </button>
                      )}
                    </div>
                    <textarea
                      id="booth3d-spec-text"
                      ref={specTextRef}
                      rows={3}
                      autoFocus={!compactScreen}
                      value={specDraft.material}
                      aria-invalid={specError !== ""}
                      aria-describedby={specError ? "booth3d-spec-error" : undefined}
                      onChange={(e) => {
                        setSpecError("");
                        setSpecDraft((d) => ({ ...d, material: e.target.value, finish: "" }));
                      }}
                      placeholder="VD: Inox xước 304 gấp hộp, hàn kín, đánh bóng mối hàn"
                      className={`field !py-2 leading-relaxed resize-none ${specError ? "!border-danger" : ""}`}
                    />
                    {specError && (
                      <p id="booth3d-spec-error" role="alert" className="flex items-center gap-1.5 text-danger">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        {specError}
                      </p>
                    )}
                  </div>

                  {/* Quantity & Unit (2 clean balanced columns) */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="booth3d-spec-qty" className="text-[13.5px] font-semibold block">Số lượng</label>
                      <input
                        id="booth3d-spec-qty"
                        type="number"
                        min={1}
                        value={specDraft.quantity}
                        onChange={(e) =>
                          setSpecDraft((d) => ({
                            ...d,
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          }))
                        }
                        className="field"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="booth3d-spec-unit" className="text-[13.5px] font-semibold block">Đơn vị tính</label>
                      <select
                        id="booth3d-spec-unit"
                        value={specDraft.unit}
                        onChange={(e) => setSpecDraft((d) => ({ ...d, unit: e.target.value }))}
                        className="field"
                      >
                        <option value="cái">cái</option>
                        <option value="bộ">bộ</option>
                        <option value="cụm">cụm</option>
                        <option value="tấm">tấm</option>
                        <option value="hệ">hệ</option>
                        <option value="m²">m²</option>
                        <option value="md">md</option>
                      </select>
                    </div>
                  </div>

                  {/* Workshop / Safety Note (full width, never clipped) */}
                  <div className="space-y-1.5">
                    <label htmlFor="booth3d-spec-note" className="text-[13.5px] font-semibold block">Ghi chú xưởng</label>
                    <input
                      id="booth3d-spec-note"
                      type="text"
                      value={specDraft.note}
                      onChange={(e) => setSpecDraft((d) => ({ ...d, note: e.target.value }))}
                      placeholder="VD: Test đèn trước khi xuất xưởng, bo cạnh gọn, bọc chống trầy..."
                      className="field"
                    />
                  </div>

                  {/* Live Export Summary Preview */}
                  <div className={`pt-3 border-t space-y-1 ${dividerCls}`}>
                    <div className={`flex flex-wrap items-center justify-between gap-2 text-xs ${mutedTextCls}`}>
                      <span className="font-medium">Sẽ ghi trên bản vẽ</span>
                      <span>Nhãn 3D, BVKT và bản vẽ AutoCAD</span>
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        livePreview ? "text-ink" : mutedTextCls
                      }`}
                    >
                      {livePreview || "Chọn một mẫu có sẵn hoặc tự gõ mô tả."}
                    </p>
                  </div>
                </form>
              </div>

              {/* Sticky Footer Actions */}
              {confirmDropSpec && (
                <div role="alertdialog" aria-label="Quy cách chưa lưu" className="flex flex-wrap items-center justify-between gap-2 px-6 max-lg:px-4 py-3 border-t border-warning-border bg-warning-soft text-xs text-ink shrink-0">
                  <span className="font-medium">Bạn chưa lưu quy cách vừa sửa.</span>
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSpecEditorTarget(null)}
                      className="btn btn-stop"
                    >
                      Bỏ, không lưu
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setConfirmDropSpec(false)}
                      className="btn btn-line"
                    >
                      Sửa tiếp
                    </button>
                  </span>
                </div>
              )}
              <div
                className={`flex items-center justify-between gap-3 px-6 max-lg:px-4 py-3.5 max-lg:py-3 border-t shrink-0 ${dividerCls}`}
              >
                <div className="flex items-center gap-2">
                  {isExistingTagged && (
                    <button
                      type="button"
                      onClick={handleDeleteSpecEditor}
                      className="btn btn-stop"
                    >
                      <Trash2 />
                      Gỡ quy cách
                    </button>
                  )}
                  {(specDraft.material || specDraft.finish || specDraft.note) && (
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId(null);
                        setSpecDraft({ ...EMPTY_SPEC_DRAFT, category: specDraft.category });
                      }}
                      className="btn btn-bare"
                    >
                      Xóa trắng
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSpecEditorTarget(null)}
                    className="btn btn-line"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    form="booth3d-spec-editor-form"
                    className="btn btn-main !px-5"
                  >
                    <Check />
                    Lưu quy cách
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Màn hình dàn bản vẽ AutoCAD */}
      {cadRequest && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[110] bg-scrim flex items-center justify-center">
              <div className="rounded-[10px] border border-line bg-surface px-5 py-3.5 shadow-modal">
                <FwLogoLoader size="md" label="Đang mở màn hình bản vẽ..." />
              </div>
            </div>
          }
        >
          <CadDrawingStudio
            request={cadRequest}
            projectName={(modelName || "Gian hàng").replace(/\.[a-z0-9]{2,5}$/i, "")}
            darkStudio={darkStudio}
            onBack={() => {
              setCadRequest(null);
              setShowOrthoModal(true);
            }}
            onClose={() => setCadRequest(null)}
          />
        </Suspense>
      )}

      {/* Interactive BVKT Preview & Direct Sheet Editor (lazy-loaded) */}
      {bvktPreviewSession && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[110] bg-scrim flex items-center justify-center">
              <div className="rounded-[10px] border border-line bg-surface px-5 py-3.5 shadow-modal">
                <FwLogoLoader size="md" label="Đang mở trình chỉnh sửa BVKT..." />
              </div>
            </div>
          }
        >
          <BvktPreviewEditorModal
            session={bvktPreviewSession}
            sourceScale={sourceScale}
            darkStudio={darkStudio}
            onBackToSelect={() => {
              setBvktPreviewSession(null);
              setShowOrthoModal(true);
            }}
            onCloseAll={() => {
              setBvktPreviewSession(null);
              setShowOrthoModal(false);
            }}
            onAddTechDrawings={onAddTechDrawings}
            onToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );
}
