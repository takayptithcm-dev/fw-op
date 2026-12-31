import React, { Suspense, useState, useRef, useEffect } from "react";
import {
  Upload,
  Image as ImageIcon,
  FileText,
  Sun,
  Moon,
  Home,
  Download,
  RefreshCw,
  Plus,
  Trash2,
  Edit2,
  Check,
  ArrowUp,
  ArrowDown,
  FileSpreadsheet,
  Save,
  FolderOpen,
  Settings,
  X,
  GripVertical,
  BookOpen,
  ZoomIn,
  ZoomOut,
  Maximize,
  Box,
  Loader2,
  Ruler,
  ArrowRight,
  ArrowLeft,
  Search,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { generateProductionManual } from "./services/geminiService";
import {
  ProductionManual,
  Annotation,
  Environment,
  PageDef,
  ManualHeaders,
} from "./types";
import { STANDARD_MATERIALS, DEFAULT_KNOWLEDGE_BASE } from "./constants";
import Chatbot from "./components/Chatbot";
import AppMenuBar, { MenuDef, DocTab } from "./components/shell/AppMenuBar";
import StartScreen from "./components/shell/StartScreen";
import ShortcutsDialog from "./components/shell/ShortcutsDialog";
import ConnectAgentDialog from "./components/shell/ConnectAgentDialog";
import { startMcpIfEnabled, useMcpLink } from "./utils/mcpLink";
import { FwLogoLoader } from "./components/shell/FwLogoLoader";
import { Loading3DCard } from "./components/shell/Loading3DCard";
import {
  RecentFile,
  addRecentFile,
  clearRecentFiles,
  handlesFromDrop,
  listRecentFiles,
  makeThumb,
  pickFileWithHandle,
  removeRecentFile,
  reopenRecentFile,
  updateRecentDetails,
} from "./utils/recentFiles";
import { PinModal } from "./components/PinModal";
import { confirmDropSpecs } from "./utils/specVisibility";
import { Loaded3DSession, SourceScale, formatWxHxD, ProductionSpecTag } from "./utils/threeUnits";

const Booth3DViewerModal = React.lazy(() =>
  import("./components/Booth3DViewerModal").then((m) => ({
    default: m.Booth3DViewerModal,
  }))
);

function createDefaultHeaders(env: Environment): ManualHeaders {
  return {
    title: "PRODUCTION MANUAL",
    subtitle: "Exhibition Booth Breakdown",
    envLabel: "Môi trường thi công",
    envValue: env === "indoor" ? "Trong nhà (Indoor)" : "Ngoài trời (Outdoor)",
    section1: "Bản vẽ chỉ định (Annotated Render)",
    sectionTech: "Bản vẽ kỹ thuật (Technical Drawings)",
    section2: "Bảng vật liệu & Quy cách (BOM)",
    sectionTechSpecs: "Quy cách sản xuất tiêu chuẩn (Technical Specifications)",
    section3: "Lưu ý chung & An toàn",
    col1: "Hạng mục",
    colQuantity: "Số lượng",
    col2: "Kích thước",
    col3: "Mô tả quy cách",
    col4: "Ghi chú thi công",
  };
}
import {
  Extracted3DProductionData,
  extract3DForProduction,
  build3DDimensionContextText,
} from "./utils/extract3DForProduction";
import {
  SUPPORTED_3D_ACCEPT,
  SUPPORTED_3D_FULL_LABEL,
  SUPPORTED_3D_SHORT_LABEL,
  isSupportedMain3DFileName,
} from "./utils/load3DModel";

export default function App() {
  const [step, setStep] = useState<number>(1);
  const [renderImages, setRenderImages] = useState<string[]>([]);
  const [techDrawings, setTechDrawings] = useState<string[]>([]);
  const [environment, setEnvironment] = useState<Environment>("indoor");
  const [loading, setLoading] = useState<boolean>(false);
  const [manual, setManual] = useState<ProductionManual | null>(null);
  const [pages, setPages] = useState<PageDef[]>([]);
  const [headers, setHeaders] = useState<ManualHeaders>(() =>
    createDefaultHeaders("indoor"),
  );
  const [bomRowHeight, setBomRowHeight] = useState<"compact" | "normal" | "relaxed">("compact");
  const [error, setError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [dragTarget, setDragTarget] = useState<"3d" | "render" | "tech" | null>(null);
  const [confirmResetApp, setConfirmResetApp] = useState(false);
  const [recents, setRecents] = useState<RecentFile[]>([]);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showConnectAgent, setShowConnectAgent] = useState(false);
  const mcpLink = useMcpLink();
  useEffect(startMcpIfEnabled, []);
  const last3DRecentRef = useRef<{ name: string; size: number } | null>(null);
  const [showBomExtras, setShowBomExtras] = useState(false);
  const model3DInputRef = useRef<HTMLInputElement>(null);
  const [darkStudio, setDarkStudio] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("fwop_theme");
      if (saved === "light") return false;
      if (saved === "dark") return true;
    } catch {
      // Ignore storage errors
    }
    // Lần đầu mở: nền sáng, cùng tông với SketchUp và bản vẽ giấy đặt cạnh bên
    return false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle("studio-dark", darkStudio);
    try {
      localStorage.setItem("fwop_theme", darkStudio ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  }, [darkStudio]);

  const [showSettings, setShowSettings] = useState(false);
  const [showKnowledgeBase, setShowKnowledgeBase] = useState(false);
  const [openTabs, setOpenTabs] = useState<
    Array<
      | {
          id: string;
          kind: "3d";
          label: string;
          session: Loaded3DSession;
          extracted: Extracted3DProductionData;
        }
    >
  >([]);
  const [activeTabId, setActiveTabId] = useState<string>("home");
  const [show3DViewer, setShow3DViewer] = useState(false);
  const [viewer3DSession, setViewer3DSession] = useState<Loaded3DSession | null>(null);
  const [extracted3D, setExtracted3D] = useState<Extracted3DProductionData | null>(null);
  const [extracting3D, setExtracting3D] = useState<boolean>(false);
  const [model3DScale, setModel3DScale] = useState<SourceScale>("m");
  const [knowledgeBase, setKnowledgeBase] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("booth_knowledge_base");
      return saved || DEFAULT_KNOWLEDGE_BASE;
    } catch {
      return DEFAULT_KNOWLEDGE_BASE;
    }
  });
  const [customMaterials, setCustomMaterials] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("booth_materials");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === "string");
        }
      }
    } catch {
      // Fallback to defaults if storage is unavailable or corrupted
    }
    return STANDARD_MATERIALS;
  });
  const [newMaterial, setNewMaterial] = useState("");
  const [materialSearch, setMaterialSearch] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [confirmResetKb, setConfirmResetKb] = useState(false);
  const [confirmResetMaterials, setConfirmResetMaterials] = useState(false);
  const [appToast, setAppToast] = useState<{
    message: string;
    type: "info" | "success" | "error";
    undoAction?: () => void;
  } | null>(null);
  const appToastTimerRef = useRef<number | null>(null);

  const showAppToast = (
    message: string,
    type: "info" | "success" | "error" = "info",
    undoAction?: () => void,
  ) => {
    setAppToast({ message, type, undoAction });
    if (appToastTimerRef.current) {
      window.clearTimeout(appToastTimerRef.current);
    }
    appToastTimerRef.current = window.setTimeout(() => {
      setAppToast(null);
    }, undoAction ? 6000 : 3200);
  };

  // Warn before closing/reloading if there is active project data
  const hasUnsavedWork = Boolean(
    manual || extracted3D || renderImages.length > 0 || techDrawings.length > 0,
  );
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedWork]);

  // Keep default env header synchronized when switching environment on Step 2
  useEffect(() => {
    setHeaders((prev) => {
      const nextDefault =
        environment === "indoor" ? "Trong nhà (Indoor)" : "Ngoài trời (Outdoor)";
      if (
        prev.envValue === "Trong nhà (Indoor)" ||
        prev.envValue === "Ngoài trời (Outdoor)"
      ) {
        return { ...prev, envValue: nextDefault };
      }
      return prev;
    });
  }, [environment]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showSettings) {
          setShowSettings(false);
          setConfirmResetMaterials(false);
        }
        if (showKnowledgeBase) {
          setShowKnowledgeBase(false);
          setConfirmResetKb(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSettings, showKnowledgeBase]);

  const [showPinModal, setShowPinModal] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const executeProtectedAction = (action: () => void) => {
    if (isUnlocked) {
      action();
    } else {
      setPendingAction(() => action);
      setShowPinModal(true);
    }
  };

  const handlePinSuccess = () => {
    setIsUnlocked(true);
    setShowPinModal(false);
    if (pendingAction) {
      pendingAction();
      setPendingAction(null);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editingValue, setEditingValue] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem("booth_materials", JSON.stringify(customMaterials));
    } catch {
      // Ignore storage quota / iframe restriction errors
    }
  }, [customMaterials]);

  const handleAddMaterial = () => {
    if (newMaterial.trim() && !customMaterials.includes(newMaterial.trim())) {
      setCustomMaterials([...customMaterials, newMaterial.trim()]);
      setNewMaterial("");
    }
  };

  const handleEditStart = (index: number, val: string) => {
    setEditingIndex(index);
    setEditingValue(val);
  };

  const handleEditSave = () => {
    if (editingIndex === null) return;
    const trimmed = editingValue.trim();
    if (!trimmed) {
      setEditingIndex(null);
      return;
    }

    // Prevent overriding with duplicate
    const isDuplicate = customMaterials.some(
      (m, idx) => m === trimmed && idx !== editingIndex,
    );
    if (isDuplicate) {
      showAppToast("Vật liệu này đã tồn tại trong danh sách.", "error");
    } else {
      const newMats = [...customMaterials];
      newMats[editingIndex] = trimmed;
      setCustomMaterials(newMats);
      showAppToast("Đã cập nhật tên vật liệu.", "success");
    }
    setEditingIndex(null);
    setEditingValue("");
  };

  const handleEditCancel = () => {
    setEditingIndex(null);
    setEditingValue("");
  };

  const handleRemoveMaterial = (mat: string) => {
    const prevMats = customMaterials;
    setCustomMaterials(customMaterials.filter((m) => m !== mat));
    showAppToast(`Đã xóa vật liệu "${mat}".`, "info", () => {
      setCustomMaterials(prevMats);
      showAppToast("Đã khôi phục vật liệu.", "success");
    });
  };

  const handleResetMaterials = () => {
    setCustomMaterials(STANDARD_MATERIALS);
    setConfirmResetMaterials(false);
    showAppToast("Đã khôi phục danh sách vật liệu mặc định.", "success");
  };

  const handleExportMaterials = () => {
    const dataStr =
      "data:text/json;charset=utf-8," +
      encodeURIComponent(JSON.stringify(customMaterials, null, 2));
    const downloadAnchorNode = document.createElement("a");
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "library_materials.json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  const handleImportMaterials = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (
          Array.isArray(json) &&
          json.every((item) => typeof item === "string")
        ) {
          setCustomMaterials(json);
          showAppToast(`Đã nhập ${json.length} vật liệu vào thư viện.`, "success");
        } else {
          showAppToast("File dữ liệu không hợp lệ. Yêu cầu danh sách chuỗi JSON.", "error");
        }
      } catch (err) {
        showAppToast("Không thể đọc file thư viện vật liệu.", "error");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const manualRef = useRef<HTMLDivElement>(null);

  const handleSaveProject = () => {
    if (!manual) return;
    const projectData = {
      renderImages,
      techDrawings,
      environment,
      manual,
      pages,
      headers,
      bomRowHeight,
      version: "1.1",
      timestamp: new Date().toISOString(),
    };

    try {
      const dataStr =
        "data:text/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(projectData));
      const downloadAnchorNode = document.createElement("a");
      downloadAnchorNode.setAttribute("href", dataStr);
      downloadAnchorNode.setAttribute(
        "download",
        `booth_project_${Date.now()}.json`,
      );
      document.body.appendChild(downloadAnchorNode); // required for firefox
      downloadAnchorNode.click();
      downloadAnchorNode.remove();
      showAppToast("Đã lưu file dự án (.json).", "success");
    } catch (err) {
      console.error("Lỗi khi lưu dự án:", err);
      showAppToast("Không thể lưu dự án. Vui lòng thử lại.", "error");
    }
  };

  const handleLoadProject = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (json.renderImages && json.manual) {
          const nextEnv: Environment = json.environment || "indoor";
          setRenderImages(json.renderImages || []);
          setTechDrawings(json.techDrawings || []);
          setEnvironment(nextEnv);
          setManual(json.manual);
          setPages(json.pages || []);
          setHeaders({
            ...createDefaultHeaders(nextEnv),
            ...(json.headers && typeof json.headers === "object" ? json.headers : {}),
          });
          setBomRowHeight(json.bomRowHeight || "compact");
          setStep(3);
          showAppToast("Đã mở lại dự án thành công.", "success");
        } else {
          showAppToast("File dự án không hợp lệ hoặc bị lỗi định dạng.", "error");
        }
      } catch (err) {
        console.error("Lỗi khi đọc file dự án:", err);
        showAppToast("Không thể đọc file dự án.", "error");
      }
    };
    reader.readAsText(file);
    // Reset file input
    e.target.value = "";
  };

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      const newImages: string[] = [];
      let loaded = 0;
      files.forEach((file) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          newImages.push(reader.result as string);
          loaded++;
          if (loaded === files.length) {
            setter((prev) => [...prev, ...newImages]);
          }
        };
        reader.readAsDataURL(file);
      });
    }
    // Reset input value so the same file can be selected again if needed
    e.target.value = "";
  };

  const removeImage = (
    index: number,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    setter((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddTechDrawingsFrom3D = (
    drawings: { dataUrl: string; title: string }[]
  ) => {
    if (drawings.length === 0) return;
    const startIdx = techDrawings.length;
    setTechDrawings((prev) => [...prev, ...drawings.map((d) => d.dataUrl)]);

    // If a Production Manual is already open on Step 3, insert the new TECH pages right after existing TECH/RENDER pages
    if (manual && pages.length > 0) {
      setPages((prevPages) => {
        const nextPages = [...prevPages];
        const newTechPages: PageDef[] = drawings.map((d, i) => ({
          id: `page-tech-ortho-${Date.now()}-${i}`,
          type: "TECH",
          title: d.title,
          techIndex: startIdx + i,
        }));

        const lastTechIdx = nextPages.map((p) => p.type).lastIndexOf("TECH");
        if (lastTechIdx !== -1) {
          nextPages.splice(lastTechIdx + 1, 0, ...newTechPages);
        } else {
          const lastRenderIdx = nextPages
            .map((p) => p.type)
            .lastIndexOf("COVER_AND_RENDER");
          if (lastRenderIdx !== -1) {
            nextPages.splice(lastRenderIdx + 1, 0, ...newTechPages);
          } else {
            nextPages.unshift(...newTechPages);
          }
        }
        return nextPages;
      });
    }
  };

  const handleSync3DSpecsToManual = (
    items: Array<{ name: string; sizeText: string; spec: ProductionSpecTag }>
  ) => {
    if (items.length === 0) return;

    const buildDesc = (spec: ProductionSpecTag, fallbackName: string) => {
      const parts = [
        spec.material.trim(),
        spec.finish.trim(),
        spec.spec.trim(),
      ].filter(Boolean);
      return parts.join(" · ") || fallbackName;
    };

    if (manual) {
      const updatedAnnotations = [...manual.annotations];
      const addedIds: string[] = [];

      items.forEach((item, idx) => {
        const cleanName = item.name.trim();
        const existingIdx = updatedAnnotations.findIndex(
          (a) => a.label.trim().toLowerCase() === cleanName.toLowerCase()
        );
        const description = buildDesc(item.spec, cleanName);
        const quantity = item.spec.quantity > 0 ? item.spec.quantity : 1;
        const unit = item.spec.unit.trim() || "cái";

        if (existingIdx !== -1) {
          const prev = updatedAnnotations[existingIdx];
          updatedAnnotations[existingIdx] = {
            ...prev,
            label: cleanName,
            material: item.spec.material.trim() || prev.material,
            spec: item.sizeText || prev.spec,
            description,
            note: item.spec.note.trim() || prev.note,
            quantity,
            unit,
          };
        } else {
          const newId = `3d-spec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
          const totalIdx = updatedAnnotations.length;
          updatedAnnotations.push({
            id: newId,
            x: 20 + ((totalIdx * 17) % 62),
            y: 24 + ((totalIdx * 15) % 52),
            label: cleanName,
            material: item.spec.material.trim(),
            spec: item.sizeText,
            description,
            note: item.spec.note.trim(),
            quantity,
            unit,
          });
          addedIds.push(newId);
        }
      });

      setManual({ ...manual, annotations: updatedAnnotations });

      if (addedIds.length > 0) {
        setPages((prevPages) => {
          const nextPages = [...prevPages];

          // Append new annotation IDs to BOM pages (5 per page)
          let remainingBom = [...addedIds];
          const lastBomIndex = nextPages.map((p) => p.type).lastIndexOf("BOM");
          let insertBomAt = lastBomIndex;
          if (lastBomIndex !== -1) {
            const existingIds = nextPages[lastBomIndex].annotationIds || [];
            const capacity = Math.max(0, 5 - existingIds.length);
            if (capacity > 0) {
              nextPages[lastBomIndex] = {
                ...nextPages[lastBomIndex],
                annotationIds: [...existingIds, ...remainingBom.slice(0, capacity)],
              };
              remainingBom = remainingBom.slice(capacity);
            }
          }
          while (remainingBom.length > 0) {
            const chunk = remainingBom.slice(0, 5);
            remainingBom = remainingBom.slice(5);
            const newBomPage: PageDef = {
              id: `page-bom-3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              type: "BOM",
              title:
                insertBomAt === -1
                  ? "Bảng vật liệu & Quy cách (BOM)"
                  : "Bảng vật liệu & Quy cách (Tiếp theo)",
              annotationIds: chunk,
            };
            if (insertBomAt !== -1) {
              nextPages.splice(insertBomAt + 1, 0, newBomPage);
              insertBomAt += 1;
            } else {
              nextPages.push(newBomPage);
              insertBomAt = nextPages.length - 1;
            }
          }

          // Also append to COVER_AND_RENDER pages if present (4 per page)
          let remainingRender = [...addedIds];
          const lastRenderIndex = nextPages
            .map((p) => p.type)
            .lastIndexOf("COVER_AND_RENDER");
          if (lastRenderIndex !== -1) {
            let insertRenderAt = lastRenderIndex;
            const existingIds = nextPages[lastRenderIndex].annotationIds || [];
            const capacity = Math.max(0, 4 - existingIds.length);
            if (capacity > 0) {
              nextPages[lastRenderIndex] = {
                ...nextPages[lastRenderIndex],
                annotationIds: [...existingIds, ...remainingRender.slice(0, capacity)],
              };
              remainingRender = remainingRender.slice(capacity);
            }
            while (remainingRender.length > 0) {
              const chunk = remainingRender.slice(0, 4);
              remainingRender = remainingRender.slice(4);
              nextPages.splice(insertRenderAt + 1, 0, {
                id: `page-render-3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                type: "COVER_AND_RENDER",
                title: "Bản vẽ chỉ định (Tiếp theo)",
                annotationIds: chunk,
              });
              insertRenderAt += 1;
            }
          }

          return nextPages;
        });
      }
      return;
    }

    // No manual yet — initialize a clean Production Manual directly from 3D specs
    const newAnnotations: Annotation[] = items.map((item, idx) => {
      const cleanName = item.name.trim();
      return {
        id: `3d-spec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        x: 20 + ((idx * 17) % 62),
        y: 24 + ((idx * 15) % 52),
        label: cleanName,
        material: item.spec.material.trim(),
        spec: item.sizeText,
        description: buildDesc(item.spec, cleanName),
        note: item.spec.note.trim(),
        quantity: item.spec.quantity > 0 ? item.spec.quantity : 1,
        unit: item.spec.unit.trim() || "cái",
      };
    });

    const hasRender =
      renderImages.length > 0 || Boolean(extracted3D?.previewImages.hero);
    if (renderImages.length === 0 && extracted3D?.previewImages.hero) {
      setRenderImages([extracted3D.previewImages.hero]);
    }

    const newManual: ProductionManual = {
      annotations: newAnnotations,
      technicalSpecifications:
        "Hồ sơ quy cách sản xuất được đồng bộ trực tiếp từ file 3D. Kiểm tra dung sai kích thước trước khi cắt CNC và lắp ráp tại xưởng.",
      generalNotes:
        "Toàn bộ kích thước W × H × D được đo trực tiếp từ mô hình 3D. Các hạng mục có điện/LED phải có CB riêng và kiểm tra sáng thử trước khi xuất xưởng.",
    };

    const initialPages: PageDef[] = [];

    if (hasRender) {
      const RENDER_ITEMS_PER_PAGE = 4;
      const numRenderPages =
        Math.ceil(newAnnotations.length / RENDER_ITEMS_PER_PAGE) || 1;
      for (let i = 0; i < numRenderPages; i++) {
        initialPages.push({
          id: `page-render-${i}`,
          type: "COVER_AND_RENDER",
          title:
            i === 0
              ? "Bản vẽ chỉ định (Annotated Render)"
              : "Bản vẽ chỉ định (Tiếp theo)",
          annotationIds: newAnnotations
            .slice(i * RENDER_ITEMS_PER_PAGE, (i + 1) * RENDER_ITEMS_PER_PAGE)
            .map((a) => a.id),
        });
      }
    }

    techDrawings.forEach((_, idx) => {
      initialPages.push({
        id: `page-tech-${idx}`,
        type: "TECH",
        title: `Bản vẽ kỹ thuật ${idx + 1}`,
        techIndex: idx,
      });
    });

    const BOM_ITEMS_PER_PAGE = 5;
    const numBomPages =
      Math.ceil(newAnnotations.length / BOM_ITEMS_PER_PAGE) || 1;
    for (let i = 0; i < numBomPages; i++) {
      initialPages.push({
        id: `page-bom-${i}`,
        type: "BOM",
        title:
          i === 0
            ? "Bảng vật liệu & Quy cách (BOM)"
            : "Bảng vật liệu & Quy cách (Tiếp theo)",
        annotationIds: newAnnotations
          .slice(i * BOM_ITEMS_PER_PAGE, (i + 1) * BOM_ITEMS_PER_PAGE)
          .map((a) => a.id),
      });
    }

    initialPages.push({
      id: "page-tech-specs",
      type: "TECH_SPECS",
      title: "Quy cách sản xuất tiêu chuẩn",
    });

    initialPages.push({
      id: "page-notes",
      type: "NOTES",
      title: "Lưu ý chung & An toàn",
    });

    setManual(newManual);
    setPages(initialPages);
    setStep(3);
  };

  const refreshRecents = () => {
    listRecentFiles().then(setRecents);
  };

  useEffect(() => {
    refreshRecents();
  }, []);

  /** Số khối đang gắn quy cách trong từng thẻ 3D */
  const taggedCounts = useRef(new Map<string, number>());

  const closeDocTab = (tabId: string) => {
    if (!confirmDropSpecs(taggedCounts.current.get(tabId) ?? 0)) return;
    taggedCounts.current.delete(tabId);
    setOpenTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === tabId);
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) {
        const fallback = next[idx - 1] || next[idx] || null;
        setActiveTabId(fallback ? fallback.id : "home");
      }
      const nextLatest3D = [...next].reverse().find((t) => t.kind === "3d");
      setExtracted3D(nextLatest3D ? nextLatest3D.extracted : null);
      setViewer3DSession(nextLatest3D ? nextLatest3D.session : null);
      return next;
    });
  };

  const pickAndOpen3D = async () => {
    const picked = await pickFileWithHandle(SUPPORTED_3D_ACCEPT, "Mô hình 3D", true);
    if (picked === null) {
      model3DInputRef.current?.click();
      return;
    }
    if (picked.length > 0) {
      handle3DFilesList(
        picked.map((p) => p.file),
        true,
        picked.length === 1 ? picked[0].handle : null
      );
    }
  };

  const is3DName = (name: string) => isSupportedMain3DFileName(name) || /\.(zip|bin|mtl|png|jpe?g|ktx2|hdr)$/i.test(name);

  const handleDroppedFiles = (files: File[], dt: DataTransfer) => {
    // Phải lấy handle đồng bộ trong sự kiện drop
    const handlesPromise = handlesFromDrop(dt);
    const main3D = files.find((f) => isSupportedMain3DFileName(f.name) || /\.zip$/i.test(f.name));
    if (main3D) {
      const related = files.filter((f) => is3DName(f.name));
      handlesPromise.then((handles) => {
        const idx = files.indexOf(main3D);
        handle3DFilesList(related, true, related.length === 1 ? handles[idx] || null : null);
      });
      return;
    }
    showAppToast(`Không nhận dạng được "${files[0].name}". FW.Op mở file 3D: ${SUPPORTED_3D_SHORT_LABEL}.`, "error");
  };

  // Ảnh thu nhỏ cho file 3D gần đây
  useEffect(() => {
    const ref = last3DRecentRef.current;
    if (!extracted3D || !ref) return;
    const hero = extracted3D.previewImages?.hero;
    const meta = `${extracted3D.parts.length} khối · ${formatWxHxD(extracted3D.overallRawSize, model3DScale, "mm")}`;
    (hero ? makeThumb(hero) : Promise.resolve(undefined)).then((thumb) =>
      updateRecentDetails("3d", ref.name, ref.size, { thumb, meta }).then(refreshRecents)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extracted3D]);

  // Phím tắt toàn cục (khi không mở màn hình 3D)
  useEffect(() => {
    // Tab 3D tự xử lý phím của nó. Nghe cả hai nơi thì một phím chạy hai việc (2 bảng phím tắt chồng nhau).
    const active3D = openTabs.some((tab) => tab.id === activeTabId && tab.kind === "3d");
    if (show3DViewer || active3D) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "o") {
        e.preventDefault();
        pickAndOpen3D();
      } else if (mod && k === "s") {
        e.preventDefault();
        if (manual) handleSaveProject();
      } else if (!mod && e.key === "?") {
        setShowShortcuts(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleOpenRecent = async (rec: RecentFile) => {
    const file = await reopenRecentFile(rec);
    if (file) {
      handle3DFilesList([file], true, rec.handle || null);
      return;
    }
    pickAndOpen3D();
  };

  const handle3DFilesList = async (
    files: File[],
    openViewer = false,
    handle: FileSystemFileHandle | null = null
  ) => {
    if (files.length === 0) return;

    const main = files.find((f) => isSupportedMain3DFileName(f.name) || /\.zip$/i.test(f.name)) || files[0];
    last3DRecentRef.current = { name: main.name, size: main.size };

    setExtracting3D(true);
    setError(null);
    try {
      const data = await extract3DForProduction({ kind: "files", files });
      const session: Loaded3DSession = { kind: "files", name: data.fileName, files };
      // Chỉ ghi vào "Gần đây" khi đọc được, file hỏng không để lại thẻ trống
      await addRecentFile({ name: main.name, kind: "3d", size: main.size, handle: handle || undefined });
      refreshRecents();
      setExtracted3D(data);
      setModel3DScale(data.suggestedScale);
      setViewer3DSession(session);
      if (openViewer) {
        const id = `3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setOpenTabs((prev) => [
          ...prev,
          { id, kind: "3d", label: data.fileName || "Không gian 3D", session, extracted: data },
        ]);
        setActiveTabId(id);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : `Không thể đọc file 3D. Hỗ trợ: ${SUPPORTED_3D_SHORT_LABEL}`;
      setError(msg);
    } finally {
      setExtracting3D(false);
    }
  };

  const handle3DFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    await handle3DFilesList(files, true);
  };

  const handleLoadDemo3DForProduction = async () => {
    setExtracting3D(true);
    setError(null);
    try {
      const data = await extract3DForProduction({ kind: "demo" });
      const session: Loaded3DSession = { kind: "demo", name: data.fileName };
      setExtracted3D(data);
      setModel3DScale("m");
      setViewer3DSession(session);
      const id = `3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setOpenTabs((prev) => [
        ...prev,
        { id, kind: "3d", label: data.fileName || "Booth Mẫu 3×3m", session, extracted: data },
      ]);
      setActiveTabId(id);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Không thể khởi tạo mô hình 3D mẫu.";
      setError(msg);
    } finally {
      setExtracting3D(false);
    }
  };

  const handleGenerate = async () => {
    if (renderImages.length === 0 && !extracted3D) {
      setError("Vui lòng tải lên File 3D hoặc hình ảnh Render 3D.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const usingHeroAsPrimaryRender = renderImages.length === 0 && extracted3D !== null;
      const effectiveRenderImages = usingHeroAsPrimaryRender
        ? [extracted3D!.previewImages.hero]
        : renderImages;

      if (usingHeroAsPrimaryRender) {
        setRenderImages(effectiveRenderImages);
      }

      const model3DContext = extracted3D
        ? build3DDimensionContextText(extracted3D, model3DScale, usingHeroAsPrimaryRender)
        : undefined;

      const model3DViews = extracted3D
        ? usingHeroAsPrimaryRender
          ? [extracted3D.previewImages.front, extracted3D.previewImages.top]
          : [
              extracted3D.previewImages.hero,
              extracted3D.previewImages.front,
              extracted3D.previewImages.top,
            ]
        : undefined;

      const result = await generateProductionManual(
        effectiveRenderImages,
        techDrawings,
        environment,
        customMaterials,
        knowledgeBase,
        model3DContext,
        model3DViews
      );

      setManual(result);

      const initialPages: PageDef[] = [];

      const RENDER_ITEMS_PER_PAGE = 4;
      const numRenderPages =
        Math.ceil(result.annotations.length / RENDER_ITEMS_PER_PAGE) || 1;

      for (let i = 0; i < numRenderPages; i++) {
        const ids = result.annotations
          .slice(i * RENDER_ITEMS_PER_PAGE, (i + 1) * RENDER_ITEMS_PER_PAGE)
          .map((a) => a.id);
        initialPages.push({
          id: `page-render-${i}`,
          type: "COVER_AND_RENDER",
          title:
            i === 0
              ? "Bản vẽ chỉ định (Annotated Render)"
              : "Bản vẽ chỉ định (Tiếp theo)",
          renderIndex: i < effectiveRenderImages.length ? i : 0,
          annotationIds: ids,
        });
      }

      techDrawings.forEach((_, idx) => {
        initialPages.push({
          id: `page-tech-${idx}`,
          type: "TECH",
          title: `Bản vẽ kỹ thuật ${idx + 1}`,
          techIndex: idx,
        });
      });

      const BOM_ITEMS_PER_PAGE = 5;
      const numBomPages =
        Math.ceil(result.annotations.length / BOM_ITEMS_PER_PAGE) || 1;
      for (let i = 0; i < numBomPages; i++) {
        const ids = result.annotations
          .slice(i * BOM_ITEMS_PER_PAGE, (i + 1) * BOM_ITEMS_PER_PAGE)
          .map((a) => a.id);
        initialPages.push({
          id: `page-bom-${i}`,
          type: "BOM",
          title:
            i === 0
              ? "Bảng vật liệu & Quy cách (BOM)"
              : "Bảng vật liệu & Quy cách (Tiếp theo)",
          annotationIds: ids,
        });
      }

      initialPages.push({
        id: "page-tech-specs",
        type: "TECH_SPECS",
        title: "Quy cách sản xuất tiêu chuẩn",
      });

      initialPages.push({
        id: "page-notes",
        type: "NOTES",
        title: "Lưu ý chung & An toàn",
      });

      setPages(initialPages);
      setStep(3);
    } catch (err: any) {
      setError(err.message || "Có lỗi xảy ra.");
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadExcel = async () => {
    if (!manual) return;
    try {
      const XLSX = await import("xlsx-js-style");
      const data = manual.annotations.map((ann, index) => ({
        STT: index + 1,
        "Hạng Mục": ann.label,
        "Số Lượng": ann.quantity || 1,
        "Kích Thước": ann.spec || "",
        "Quy Cách & Vật Liệu": ann.description || "",
        "Ghi Chú": ann.note || "",
      }));

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "BOM");

      const cols = [
        { wch: 8 }, // STT
        { wch: 30 }, // Hạng Mục
        { wch: 12 }, // Số lượng
        { wch: 25 }, // Kích Thước
        { wch: 45 }, // Quy Cách & Vật Liệu
        { wch: 25 }, // Ghi chú
      ];
      worksheet["!cols"] = cols;

      const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1:F1");
      
      const headerBorder = {
        top: { style: "thin", color: { rgb: "1E3A8A" } },
        bottom: { style: "thin", color: { rgb: "1E3A8A" } },
        left: { style: "thin", color: { rgb: "1E3A8A" } },
        right: { style: "thin", color: { rgb: "1E3A8A" } },
      };

      const cellBorder = {
        top: { style: "thin", color: { rgb: "E5E7EB" } },
        bottom: { style: "thin", color: { rgb: "E5E7EB" } },
        left: { style: "thin", color: { rgb: "E5E7EB" } },
        right: { style: "thin", color: { rgb: "E5E7EB" } },
      };

      const headerStyle = {
        font: { bold: true, color: { rgb: "FFFFFF" }, sz: 12 },
        fill: { fgColor: { rgb: "3B82F6" } },
        alignment: { horizontal: "center", vertical: "center", wrapText: true },
        border: headerBorder
      };

      const cellStyle = {
        font: { sz: 11, color: { rgb: "1F2937" } },
        alignment: { vertical: "center", wrapText: true },
        border: cellBorder
      };
      
      const centerStyle = {
        ...cellStyle,
        alignment: { horizontal: "center", vertical: "center", wrapText: true },
      };

      for (let R = range.s.r; R <= range.e.r; ++R) {
        for (let C = range.s.c; C <= range.e.c; ++C) {
          const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });
          if (!worksheet[cellAddress]) continue;
          
          if (R === 0) {
            worksheet[cellAddress].s = headerStyle;
          } else {
            if (C === 0 || C === 2) {
              worksheet[cellAddress].s = centerStyle;
            } else {
              worksheet[cellAddress].s = cellStyle;
            }
          }
        }
      }

      const rows = [{ hpt: 35 }]; // Header row height
      for (let R = range.s.r + 1; R <= range.e.r; ++R) {
        rows.push({ hpt: 45 }); // Data rows height
      }
      worksheet["!rows"] = rows;

      XLSX.writeFile(workbook, "Booth_BOM.xlsx");
      showAppToast("Đã xuất bảng BOM Excel thành công.", "success");
    } catch (err) {
      console.error("Lỗi khi tạo Excel:", err);
      showAppToast("Không thể tạo file Excel.", "error");
    }
  };

  const handleDownloadPDF = async () => {
    if (!manualRef.current || exportingPdf) return;
    setExportingPdf(true);
    setPdfProgress(null);
    try {
      const [{ default: jsPDF }, { toJpeg }] = await Promise.all([
        import("jspdf"),
        import("html-to-image"),
      ]);
      const pdf = new jsPDF("l", "mm", "a4");
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const pageElements = Array.from(
        manualRef.current.querySelectorAll(".printable-page"),
      );

      for (let i = 0; i < pageElements.length; i++) {
        setPdfProgress({ current: i + 1, total: pageElements.length });
        const pageEl = pageElements[i] as HTMLElement;
        const { scrollWidth, scrollHeight } = pageEl;
        const imgData = await toJpeg(pageEl, {
          quality: 1.0,
          pixelRatio: 3,
          backgroundColor: "#ffffff",
          width: scrollWidth,
          height: scrollHeight,
          style: {
            boxShadow: "none",
            border: "none",
            borderRadius: "0",
            margin: "0",
          },
          filter: (node) => {
            if (node.classList && node.classList.contains("no-print")) {
              return false;
            }
            return true;
          },
        });

        const imgProps = pdf.getImageProperties(imgData);
        const ratio = imgProps.width / imgProps.height;
        let scaledWidth = pdfWidth;
        let scaledHeight = scaledWidth / ratio;

        if (scaledHeight > pageHeight) {
          scaledHeight = pageHeight;
          scaledWidth = scaledHeight * ratio;
        }

        if (i > 0) {
          pdf.addPage();
        }

        const xOffset = (pdfWidth - scaledWidth) / 2;
        const yOffset = (pageHeight - scaledHeight) / 2;

        pdf.addImage(imgData, "JPEG", xOffset, yOffset, scaledWidth, scaledHeight);
      }

      pdf.save("Booth_Production_Manual.pdf");
      showAppToast("Đã xuất hồ sơ PDF thành công.", "success");
    } catch (err) {
      console.error("Lỗi khi tạo PDF:", err);
      showAppToast("Không thể tạo file PDF.", "error");
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  const resetApp = () => {
    setStep(1);
    setRenderImages([]);
    setTechDrawings([]);
    setExtracted3D(null);
    setManual(null);
    setPages([]);
    setHeaders(createDefaultHeaders(environment));
    setError(null);
    setConfirmResetApp(false);
    showAppToast("Đã tạo dự án mới.", "info");
  };

  const filteredMaterials = customMaterials
    .map((mat, index) => ({ mat, index }))
    .filter(({ mat }) =>
      mat.toLowerCase().includes(materialSearch.trim().toLowerCase()),
    );

  const canGoStep2 = Boolean(extracted3D || renderImages.length > 0);
  const canGoStep3 = Boolean(manual);

  const inputSummaryParts = [
    extracted3D ? `1 file 3D (${extracted3D.parts.length} khối)` : null,
    renderImages.length > 0 ? `${renderImages.length} ảnh Render` : null,
    techDrawings.length > 0 ? `${techDrawings.length} bản vẽ kỹ thuật` : null,
  ].filter(Boolean) as string[];

  const stepItems = [
    { id: 1, num: "01", label: "Trang chủ", shortLabel: "Trang chủ", enabled: true },
    { id: 2, num: "02", label: "Phương án", shortLabel: "Phương án", enabled: canGoStep2 },
    { id: 3, num: "03", label: "Hồ sơ BOM", shortLabel: "Hồ sơ", enabled: canGoStep3 },
  ];

  const appMenus: MenuDef[] = [
    {
      id: "file",
      label: "File",
      items: [
        { label: "Mở file 3D…", shortcut: "Ctrl+O", onSelect: pickAndOpen3D },
        { label: "Mở dự án (.json)…", onSelect: () => fileInputRef.current?.click() },
        { type: "separator" },
        { type: "label", label: "Mẫu" },
        { label: "Booth mẫu 3×3 m", onSelect: handleLoadDemo3DForProduction },
        { type: "separator" },
        { label: "Về Trang chủ", onSelect: () => setActiveTabId("home") },
      ],
    },
    {
      id: "edit",
      label: "Sửa",
      items: [
        { label: "Thư viện vật liệu…", onSelect: () => setShowSettings(true) },
        { label: "Quy cách sản xuất…", onSelect: () => executeProtectedAction(() => setShowKnowledgeBase(true)) },
      ],
    },
    {
      id: "view",
      label: "Xem",
      items: [
        { label: "Giao diện tối", checked: darkStudio, onSelect: () => setDarkStudio(true) },
        { label: "Giao diện sáng", checked: !darkStudio, onSelect: () => setDarkStudio(false) },
      ],
    },
    {
      id: "tools",
      label: "Công cụ",
      items: [
        {
          label: openTabs.some((t) => t.kind === "3d") ? "Mở lại không gian 3D" : "Không gian 3D…",
          onSelect: () => {
            const latest3D = [...openTabs].reverse().find((t) => t.kind === "3d");
            if (latest3D) setActiveTabId(latest3D.id);
            else pickAndOpen3D();
          },
        },
        { type: "separator" },
        { label: "Kết nối AI (MCP)…", checked: mcpLink.enabled, onSelect: () => setShowConnectAgent(true) },
      ],
    },
    {
      id: "help",
      label: "Trợ giúp",
      items: [{ label: "Phím tắt", shortcut: "?", onSelect: () => setShowShortcuts(true) }],
    },
  ];

  const appTabs: DocTab[] = [
    {
      id: "home",
      label: "Trang chủ",
      kind: "home",
      active: activeTabId === "home",
      onSelect: () => setActiveTabId("home"),
    },
    ...openTabs.map((t) => ({
      id: t.id,
      label: t.label,
      kind: t.kind,
      active: activeTabId === t.id,
      onSelect: () => setActiveTabId(t.id),
      onClose: () => closeDocTab(t.id),
    })),
  ];

  const latest3DTab = [...openTabs].reverse().find((t) => t.kind === "3d") || null;

  return (
    <div
      className={`h-screen flex flex-col overflow-hidden bg-canvas text-ink font-sans selection:bg-accent-soft selection:text-ink ${
        darkStudio ? "studio-dark" : ""
      }`}
    >
      <AppMenuBar
        menus={appMenus}
        tabs={appTabs}
        darkStudio={darkStudio}
        onToggleTheme={() => setDarkStudio((v) => !v)}
        onLogoClick={() => setStep(1)}
      />

      {/* Hidden dedicated file inputs (dự phòng khi trình duyệt không có showOpenFilePicker) */}
      <input
        ref={model3DInputRef}
        type="file"
        accept={SUPPORTED_3D_ACCEPT}
        multiple
        aria-label="Chọn file mô hình 3D hoặc ZIP"
        onChange={handle3DFileUpload}
        className="hidden"
      />
      <input
        type="file"
        accept=".json"
        id="load-project"
        aria-label="Chọn file dự án JSON để mở"
        ref={fileInputRef}
        className="hidden"
        onChange={handleLoadProject}
      />

      {step > 1 && (
        <div className="h-10 shrink-0 flex items-center gap-3 px-4 bg-surface border-b border-line no-print">
          <span className="text-[12px] font-medium text-ink-muted hidden sm:inline">Hồ sơ BOM</span>
                <nav
                  className="flex items-center p-0.5 rounded-lg bg-surface-subtle border border-line"
                  aria-label="Các bước hồ sơ BOM"
                >
                  {stepItems.map((item) => {
                    const isCurrent = step === item.id;
                    const isDone = step > item.id && item.enabled;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!item.enabled || loading}
                        aria-current={isCurrent ? "step" : undefined}
                        onClick={() => {
                          if (item.enabled && !loading) {
                            setError(null);
                            setStep(item.id);
                          }
                        }}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-tactile whitespace-nowrap ${
                          isCurrent
                            ? "bg-surface text-ink border border-line-strong"
                            : item.enabled
                            ? "text-ink-secondary hover:text-ink"
                            : "text-ink-muted/50 cursor-not-allowed"
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded text-xs font-mono tabular-nums flex items-center justify-center shrink-0 ${
                            isCurrent
                              ? "bg-accent text-accent-ink font-bold"
                              : isDone
                              ? "text-success"
                              : "text-ink-muted"
                          }`}
                        >
                          {isDone ? <Check className="w-3 h-3" /> : item.id}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
        </div>
      )}

      {step === 1 && (
        <>
          {error && (
            <div
              role="alert"
              className="shrink-0 flex items-center gap-2 border-b border-danger-border bg-danger-soft px-4 py-2 text-[13px] text-danger"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError(null)} className="w-6 h-6 rounded flex items-center justify-center hover:bg-surface/40" aria-label="Đóng thông báo lỗi">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <StartScreen
            recents={recents}
            onOpen3D={pickAndOpen3D}
            onOpenProject={() => fileInputRef.current?.click()}
            onDemo3D={handleLoadDemo3DForProduction}
            onDropFiles={handleDroppedFiles}
            onOpenRecent={handleOpenRecent}
            onRemoveRecent={(rec) => removeRecentFile(rec.id).then(refreshRecents)}
            onClearRecents={() => clearRecentFiles().then(refreshRecents)}
            onOpenMaterials={() => setShowSettings(true)}
            onOpenKnowledge={() => executeProtectedAction(() => setShowKnowledgeBase(true))}
            loading3D={extracting3D}
            supported3D={SUPPORTED_3D_SHORT_LABEL}
            current3D={
              latest3DTab
                ? {
                    name: latest3DTab.extracted.fileName,
                    detail: `${latest3DTab.extracted.parts.length} khối · ${formatWxHxD(latest3DTab.extracted.overallRawSize, model3DScale, "mm")}`,
                    thumb: latest3DTab.extracted.previewImages.hero,
                    onResume: () => setActiveTabId(latest3DTab.id),
                    onDismiss: () => closeDocTab(latest3DTab.id),
                  }
                : null
            }
            bomPanel={
              <div className="text-left bg-surface border border-line rounded-lg overflow-hidden divide-y divide-line">
                  <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-line">
                    {/* Render images */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink">
                          Hình ảnh Render 3D ({renderImages.length})
                        </span>
                        <label className="cursor-pointer text-xs font-semibold text-accent hover:text-accent-hover inline-flex items-center gap-1">
                          <Plus className="w-3.5 h-3.5" />
                          <span>Thêm ảnh</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            aria-label="Thêm hình ảnh Render 3D"
                            onChange={(e) => handleImageUpload(e, setRenderImages)}
                            className="sr-only"
                          />
                        </label>
                      </div>
                      {renderImages.length > 0 ? (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {renderImages.map((img, idx) => (
                            <div key={idx} className="relative shrink-0">
                              <img
                                src={img}
                                alt={`Render preview ${idx + 1}`}
                                className="w-16 h-16 object-contain rounded border border-line bg-canvas"
                              />
                              <button
                                type="button"
                                onClick={() => removeImage(idx, setRenderImages)}
                                aria-label="Xóa ảnh Render"
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-surface border border-line text-ink-muted hover:text-danger flex items-center justify-center"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-ink-muted">Chưa có ảnh Render (PNG, JPG, WEBP).</p>
                      )}
                    </div>

                    {/* Tech drawings */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink">
                          Bản vẽ kỹ thuật 2D / PDF ({techDrawings.length})
                        </span>
                        <label className="cursor-pointer text-xs font-semibold text-accent hover:text-accent-hover inline-flex items-center gap-1">
                          <Plus className="w-3.5 h-3.5" />
                          <span>Thêm file</span>
                          <input
                            type="file"
                            accept="image/*,.pdf"
                            multiple
                            aria-label="Thêm bản vẽ kỹ thuật 2D hoặc PDF"
                            onChange={(e) => handleImageUpload(e, setTechDrawings)}
                            className="sr-only"
                          />
                        </label>
                      </div>
                      {techDrawings.length > 0 ? (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {techDrawings.map((doc, idx) => (
                            <div key={idx} className="relative shrink-0">
                              {doc.startsWith("data:image") ? (
                                <img
                                  src={doc}
                                  alt={`Tech drawing preview ${idx + 1}`}
                                  className="w-16 h-16 object-contain rounded border border-line bg-canvas"
                                />
                              ) : (
                                <div className="w-16 h-16 rounded border border-line bg-canvas flex flex-col items-center justify-center">
                                  <FileText className="w-4 h-4 text-accent" />
                                  <span className="text-xs font-mono text-ink-muted">PDF</span>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => removeImage(idx, setTechDrawings)}
                                aria-label="Xóa bản vẽ"
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-surface border border-line text-ink-muted hover:text-danger flex items-center justify-center"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-ink-muted">Tùy chọn · Đính kèm mặt bằng kích thước.</p>
                      )}
                    </div>
                  </div>

                  <div className="px-4 py-3 bg-surface-subtle/35 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-ink-secondary">
                      {inputSummaryParts.length > 0
                        ? `Đã sẵn sàng: ${inputSummaryParts.join(" · ")}`
                        : "Cần ít nhất 1 file 3D hoặc ảnh Render để lập hồ sơ BOM."}
                    </span>
                    <button
                      type="button"
                      disabled={!canGoStep2 || extracting3D}
                      onClick={() => {
                        setError(null);
                        setStep(2);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-tactile"
                    >
                      <span>Tiếp tục · Phương án</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
              </div>
            }
          />
        </>
      )}

      <div className={step === 1 ? "hidden" : "flex-1 min-h-0 overflow-y-auto"}>
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-16 sm:pt-10">
        {step === 2 && (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="space-y-1.5">
              <h1 className="text-2xl sm:text-[30px] font-bold tracking-tight text-ink">
                Chọn môi trường thi công
              </h1>
              <p className="text-sm text-ink-secondary">
                Môi trường lắp đặt giúp đề xuất vật liệu, kết cấu khung xương và tiêu chuẩn an toàn phù hợp.
              </p>
            </div>

            {/* Concise Input Context Bar */}
            {inputSummaryParts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-2 min-w-0 text-ink-secondary">
                  <Box className="w-4 h-4 text-accent shrink-0" />
                  <span className="font-semibold text-ink">Tài liệu đã nạp:</span>
                  <span>{inputSummaryParts.join(" · ")}</span>
                  {extracted3D && (
                    <>
                      <span className="text-line-strong" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-accent">
                        {formatWxHxD(extracted3D.overallRawSize, model3DScale, "mm")}
                      </span>
                    </>
                  )}
                </div>
                {extracted3D && (
                  <button
                    type="button"
                    onClick={() => setShow3DViewer(true)}
                    className="text-xs font-semibold text-accent hover:text-accent-hover whitespace-nowrap shrink-0"
                  >
                    Mở trình xem 3D
                  </button>
                )}
              </div>
            )}

            {/* Environment Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setEnvironment("indoor")}
                className={`relative p-5 rounded-xl border text-left transition-tactile ${
                  environment === "indoor"
                    ? "border-accent bg-accent-soft/45"
                    : "border-line bg-surface hover:border-line-strong"
                }`}
              >
                <div className="flex items-start gap-4">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-tactile ${
                      environment === "indoor"
                        ? "bg-accent text-accent-ink"
                        : "bg-surface-subtle text-ink-secondary border border-line"
                    }`}
                  >
                    <Home className="w-5 h-5" />
                  </div>
                  <div className="pr-6">
                    <h2 className="text-base font-bold text-ink">
                      Trong nhà (Indoor)
                    </h2>
                    <p className="text-[13px] text-ink-secondary mt-1 leading-relaxed">
                      Trung tâm triển lãm, TTTM, khách sạn. Ưu tiên ván MDF, Formex CNC, decal, hộp đèn mica và hoàn thiện mịn.
                    </p>
                  </div>
                </div>
                {environment === "indoor" && (
                  <div className="absolute top-4 right-4 w-5 h-5 bg-accent rounded-md flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 text-accent-ink" />
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setEnvironment("outdoor")}
                className={`relative p-5 rounded-xl border text-left transition-tactile ${
                  environment === "outdoor"
                    ? "border-accent bg-accent-soft/45"
                    : "border-line bg-surface hover:border-line-strong"
                }`}
              >
                <div className="flex items-start gap-4">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-tactile ${
                      environment === "outdoor"
                        ? "bg-accent text-accent-ink"
                        : "bg-surface-subtle text-ink-secondary border border-line"
                    }`}
                  >
                    <Sun className="w-5 h-5" />
                  </div>
                  <div className="pr-6">
                    <h2 className="text-base font-bold text-ink">
                      Ngoài trời (Outdoor)
                    </h2>
                    <p className="text-[13px] text-ink-secondary mt-1 leading-relaxed">
                      Sự kiện ngoài trời chịu mưa gió. Ưu tiên khung sắt gia cường, ván nhựa chịu nước, căng bạt Hiflex và đối trọng.
                    </p>
                  </div>
                </div>
                {environment === "outdoor" && (
                  <div className="absolute top-4 right-4 w-5 h-5 bg-accent rounded-md flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 text-accent-ink" />
                  </div>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between pt-5 border-t border-line">
              <button
                type="button"
                disabled={loading}
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-semibold text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-lg disabled:opacity-45 disabled:cursor-not-allowed transition-tactile"
              >
                <ArrowLeft className="w-4 h-4" />
                Quay lại
              </button>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent hover:bg-accent-hover text-accent-ink text-[13px] font-semibold rounded-lg disabled:opacity-65 transition-tactile"
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Đang bóc tách hồ sơ...
                  </>
                ) : (
                  <>
                    <span>Tạo Hồ sơ sản xuất</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            {loading && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-3 rounded-xl border border-accent-border bg-accent-soft/50 px-4 py-3 text-sm text-ink"
              >
                <FwLogoLoader size="sm" className="shrink-0" />
                <span>
                  AI đang phân tích hình ảnh &amp; dữ liệu 3D để lập bảng BOM (thường mất 10–30 giây). Vui lòng giữ nguyên tab này.
                </span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={loading}
                  className="px-3 py-1.5 rounded-lg border border-danger-border bg-surface text-danger hover:bg-danger-soft text-xs font-semibold transition-tactile shrink-0"
                >
                  Thử lại
                </button>
              </div>
            )}
          </div>
        )}

        {step === 3 && manual && (
          <div className="space-y-6">
            {/* Dedicated Contextual Document Action Bar */}
            <div className="no-print sticky top-16 z-30 bg-surface border border-line rounded-xl px-4 py-2.5 shadow-float flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm min-w-0">
                <span className="font-heading font-bold text-ink">Hồ sơ sản xuất</span>
                <span className="text-line-strong" aria-hidden="true">·</span>
                <span className="text-ink-secondary font-mono tabular-nums text-xs">
                  {pages.length} trang
                </span>
                <span className="text-line-strong" aria-hidden="true">·</span>
                <span className="text-ink-secondary font-mono tabular-nums text-xs">
                  {manual.annotations.length} hạng mục BOM
                </span>
                <span className="text-line-strong hidden sm:inline" aria-hidden="true">·</span>
                <span className="text-ink-muted text-xs hidden sm:inline">
                  {environment === "indoor" ? "Trong nhà" : "Ngoài trời"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {confirmResetApp ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-soft px-2.5 py-1 text-xs">
                    <span className="text-danger font-medium whitespace-nowrap">Xóa bản hiện tại?</span>
                    <button
                      type="button"
                      onClick={resetApp}
                      className="px-2 py-1 rounded bg-danger text-accent-ink font-semibold transition-tactile"
                    >
                      Xác nhận tạo mới
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetApp(false)}
                      className="px-2 py-1 rounded border border-line bg-surface text-ink-secondary hover:bg-surface-subtle font-medium transition-tactile"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmResetApp(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-ink hover:bg-surface-subtle rounded-lg transition-tactile whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Tạo mới
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveProject}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink bg-surface-subtle hover:bg-surface-hover border border-line rounded-lg transition-tactile whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Lưu dự án
                </button>
                <div className="w-px h-5 bg-line mx-0.5 hidden sm:block" />
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-success bg-success-soft hover:opacity-90 border border-success-border rounded-lg transition-tactile whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Tải Excel BOM
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPDF}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-65 disabled:cursor-not-allowed rounded-lg transition-tactile whitespace-nowrap"
                >
                  {exportingPdf ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {pdfProgress
                          ? `Đang xuất ${pdfProgress.current}/${pdfProgress.total}...`
                          : "Đang xuất PDF..."}
                      </span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>Xuất PDF</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <ManualDisplay
              manual={manual}
              setManual={setManual}
              renderImages={renderImages}
              techDrawings={techDrawings}
              manualRef={manualRef}
              pages={pages}
              setPages={setPages}
              headers={headers}
              setHeaders={setHeaders}
              customMaterials={customMaterials}
              bomRowHeight={bomRowHeight}
              setBomRowHeight={setBomRowHeight}
              onNotify={showAppToast}
            />
          </div>
        )}
      </main>
      </div>

      {/* Non-blocking App Toast with optional Undo */}
      {appToast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] max-w-[calc(100vw-32px)]"
        >
          <div
            className={`pointer-events-auto flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-[13px] font-medium shadow-float ${
              appToast.type === "error"
                ? "bg-danger text-accent-ink border-danger"
                : "bg-ink text-surface border-ink"
            }`}
          >
            {appToast.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            )}
            <span className="truncate">{appToast.message}</span>
            {appToast.undoAction && (
              <button
                type="button"
                onClick={() => {
                  const fn = appToast.undoAction;
                  if (appToastTimerRef.current) {
                    window.clearTimeout(appToastTimerRef.current);
                  }
                  setAppToast(null);
                  fn?.();
                }}
                className="ml-1 px-2 py-0.5 rounded-md bg-surface/15 hover:bg-surface/25 text-xs font-semibold underline-offset-2 underline shrink-0 transition-tactile"
              >
                Hoàn tác
              </button>
            )}
          </div>
        </div>
      )}

      {/* Chatbot Widget */}
      <Chatbot knowledgeBase={knowledgeBase} />

      {/* Knowledge Base Modal */}
      {showKnowledgeBase && (
        <div
          className="fixed inset-0 bg-scrim z-[100] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kb-modal-title"
          onClick={() => {
            setShowKnowledgeBase(false);
            setConfirmResetKb(false);
          }}
        >
          <div
            className="bg-surface rounded-[14px] shadow-modal border border-line max-w-4xl w-full flex flex-col max-h-[88vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-line">
              <div>
                <h2 id="kb-modal-title" className="text-[18px] font-semibold text-ink">
                  Thư mục Kiến thức quy cách
                </h2>
                <p className="text-[13.5px] text-ink-secondary mt-0.5">
                  Nguồn kiến thức chuẩn dùng cho gợi ý bóc tách &amp; quy cách sản xuất. Thay đổi được lưu tự động.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowKnowledgeBase(false);
                  setConfirmResetKb(false);
                }}
                className="btn btn-bare btn-icon shrink-0"
                aria-label="Đóng"
              >
                <X />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 bg-canvas">
              <textarea
                value={knowledgeBase}
                onChange={(e) => {
                  setKnowledgeBase(e.target.value);
                  try {
                    localStorage.setItem("booth_knowledge_base", e.target.value);
                  } catch {
                    // Ignore storage quota errors
                  }
                }}
                className="w-full h-full min-h-[400px] bg-surface border border-line-strong rounded-lg p-4 text-[14px] leading-relaxed text-ink focus:border-accent outline-none transition-tactile"
                placeholder="Nhập kiến thức chuyên môn, quy cách vật liệu..."
                spellCheck={false}
              />
            </div>

            <div className="px-6 py-3.5 border-t border-line bg-surface flex flex-wrap justify-between items-center gap-3">
              {confirmResetKb ? (
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="text-ink-secondary font-medium">
                    Khôi phục kiến thức mặc định?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setKnowledgeBase(DEFAULT_KNOWLEDGE_BASE);
                      try {
                        localStorage.setItem("booth_knowledge_base", DEFAULT_KNOWLEDGE_BASE);
                      } catch {
                        // Ignore storage quota errors
                      }
                      setConfirmResetKb(false);
                      showAppToast("Đã khôi phục kiến thức quy cách chuẩn.", "success");
                    }}
                    className="btn btn-sm bg-danger text-on-danger"
                  >
                    Xác nhận
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetKb(false)}
                    className="btn btn-sm btn-line"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetKb(true)}
                  className="btn btn-bare"
                >
                  Khôi phục mặc định
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowKnowledgeBase(false);
                  setConfirmResetKb(false);
                  showAppToast("Đã lưu thư mục kiến thức.", "success");
                }}
                className="btn btn-main !px-5"
              >
                Lưu &amp; Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings / Material Library Modal */}
      {showSettings && (
        <div
          className="fixed inset-0 bg-scrim z-[100] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="materials-modal-title"
          onClick={() => {
            setShowSettings(false);
            setConfirmResetMaterials(false);
          }}
        >
          <div
            className="bg-surface rounded-[14px] shadow-modal border border-line max-w-2xl w-full flex flex-col max-h-[88vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-line">
              <div>
                <h2 id="materials-modal-title" className="text-[18px] font-semibold text-ink">
                  Thư viện vật liệu
                </h2>
                <p className="text-[13.5px] text-ink-secondary mt-0.5">
                  Danh sách vật liệu gợi ý nhanh trong bảng BOM và trình gắn quy cách 3D.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSettings(false);
                  setConfirmResetMaterials(false);
                }}
                className="btn btn-bare btn-icon shrink-0"
                aria-label="Đóng"
              >
                <X />
              </button>
            </div>

            {/* Search bar + count */}
            <div className="px-6 py-3 bg-surface border-b border-line flex items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={materialSearch}
                  onChange={(e) => setMaterialSearch(e.target.value)}
                  placeholder="Tìm kiếm vật liệu..."
                  className="field !pl-9 !pr-8"
                />
                {materialSearch && (
                  <button
                    type="button"
                    onClick={() => setMaterialSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                    title="Xóa tìm kiếm"
                    aria-label="Xóa từ khóa tìm kiếm"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="text-xs tabular-nums text-ink-muted shrink-0">
                {filteredMaterials.length} / {customMaterials.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-2">
              <ul className="divide-y divide-line">
                {filteredMaterials.map(({ mat, index: i }) => (
                  <li
                    key={mat}
                    className="flex items-center justify-between px-3 py-1.5 min-h-12 hover:bg-surface-subtle transition-tactile"
                  >
                    {editingIndex === i ? (
                      <div className="flex-1 flex items-center gap-1.5 mr-2">
                        <input
                          autoFocus
                          type="text"
                          aria-label="Chỉnh sửa tên vật liệu"
                          className="field flex-1"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleEditSave();
                            if (e.key === "Escape") {
                              e.stopPropagation();
                              handleEditCancel();
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleEditSave}
                          className="btn btn-main btn-icon shrink-0"
                          title="Lưu thay đổi"
                          aria-label="Lưu tên vật liệu"
                        >
                          <Check />
                        </button>
                        <button
                          type="button"
                          onClick={handleEditCancel}
                          className="btn btn-line btn-icon shrink-0"
                          title="Hủy sửa"
                          aria-label="Hủy sửa vật liệu"
                        >
                          <X />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[14px] text-ink flex-1 break-words mr-3">
                        {mat}
                      </span>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      {editingIndex !== i && (
                        <button
                          type="button"
                          onClick={() => handleEditStart(i, mat)}
                          className="btn btn-bare btn-icon"
                          title="Sửa vật liệu"
                          aria-label={`Sửa vật liệu ${mat}`}
                        >
                          <Edit2 />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveMaterial(mat)}
                        className="btn btn-bare btn-icon hover:!text-danger"
                        title="Xóa vật liệu"
                        aria-label={`Xóa vật liệu ${mat}`}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {filteredMaterials.length === 0 && (
                <p className="text-center text-ink-muted py-8 text-sm">
                  {materialSearch
                    ? "Không tìm thấy vật liệu phù hợp."
                    : "Danh sách vật liệu trống."}
                </p>
              )}
            </div>

            <div className="px-6 py-4 border-t border-line bg-surface space-y-3.5">
              <div className="flex items-center gap-2.5">
                <input
                  type="text"
                  value={newMaterial}
                  onChange={(e) => setNewMaterial(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAddMaterial()}
                  placeholder="Thêm vật liệu mới (VD: Ván MDF 18mm CNC dán decal...)"
                  className="field flex-1"
                />
                <button
                  type="button"
                  onClick={handleAddMaterial}
                  className="btn btn-main"
                >
                  <Plus className="w-4 h-4" /> Thêm
                </button>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-line">
                <div className="flex flex-wrap items-center gap-3 text-xs sm:text-[13px]">
                  <button
                    type="button"
                    onClick={handleExportMaterials}
                    className="flex items-center gap-1.5 text-ink-secondary hover:text-accent font-medium transition-tactile"
                  >
                    <Download className="w-3.5 h-3.5" /> Xuất JSON
                  </button>
                  <label className="flex items-center gap-1.5 text-ink-secondary hover:text-accent font-medium transition-tactile cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Nhập JSON
                    <input
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={handleImportMaterials}
                    />
                  </label>
                  <span className="text-line-strong" aria-hidden="true">|</span>
                  {confirmResetMaterials ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-ink-secondary font-medium">Khôi phục gốc?</span>
                      <button
                        type="button"
                        onClick={handleResetMaterials}
                        className="btn btn-sm bg-danger text-on-danger"
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetMaterials(false)}
                        className="btn btn-sm btn-line"
                      >
                        Hủy
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetMaterials(true)}
                      className="text-warning hover:underline font-medium transition-tactile"
                    >
                      Khôi phục gốc
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(false);
                    setConfirmResetMaterials(false);
                  }}
                  className="btn btn-line !px-5"
                >
                  Hoàn tất
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pin Authorization Modal */}
      <PinModal
        isOpen={showPinModal}
        onClose={() => {
          setShowPinModal(false);
          setPendingAction(null);
        }}
        onSuccess={handlePinSuccess}
      />

      {/* Subtle FW logo loading overlay when extracting 3D model */}
      {extracting3D && <Loading3DCard name={last3DRecentRef.current?.name} bytes={last3DRecentRef.current?.size} />}

      {/* Multi-Tab Open 3D Studio Workspaces (kept mounted when switching tabs or returning Home) */}
      {openTabs.map((tab) => (
          <Suspense
            key={tab.id}
            fallback={
              activeTabId === tab.id ? (
                <div className="fixed inset-0 z-[90] bg-canvas/80 backdrop-blur-[2px] flex items-center justify-center">
                  <div className="rounded-xl border border-line bg-surface px-6 py-4 shadow-modal">
                    <FwLogoLoader size="lg" vertical label="Đang tải không gian 3D..." />
                  </div>
                </div>
              ) : null
            }
          >
            <Booth3DViewerModal
              isOpen={true}
              isActive={activeTabId === tab.id}
              onRequestActivate={() => setActiveTabId(tab.id)}
              onOpenConnectAgent={() => setShowConnectAgent(true)}
              sharedTabs={appTabs}
              onClose={() => setActiveTabId("home")}
              session={tab.session}
              onTaggedCountChange={(count) => {
                taggedCounts.current.set(tab.id, count);
              }}
              onSessionChange={(nextSession) => {
                if (!nextSession) return;
                setOpenTabs((prev) =>
                  prev.map((t) =>
                    t.id === tab.id && t.kind === "3d"
                      ? { ...t, label: nextSession.name || t.label, session: nextSession }
                      : t
                  )
                );
              }}
              materialOptions={customMaterials}
              darkStudio={darkStudio}
              onToggleDarkStudio={() => setDarkStudio((v) => !v)}
            />
          </Suspense>
      ))}

      <ShortcutsDialog open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <ConnectAgentDialog open={showConnectAgent} onClose={() => setShowConnectAgent(false)} />

      {/* Thanh trạng thái dưới cùng */}
      <footer className="hidden sm:flex shrink-0 h-8 bg-surface border-t border-line px-4 items-center justify-between gap-4 text-xs text-ink-muted no-print">
        <span className="truncate">
          {extracted3D
            ? `Đang mở: ${extracted3D.parts.length} khối · ${formatWxHxD(extracted3D.overallRawSize, model3DScale, "mm")}`
            : "File được xử lý trên máy bạn"}
        </span>
        <span className="flex items-center gap-4 shrink-0">
          <span><kbd className="font-sans font-semibold text-ink-secondary">Ctrl+O</kbd> Mở file 3D</span>
          <span><kbd className="font-sans font-semibold text-ink-secondary">?</kbd> Phím tắt</span>
        </span>
      </footer>
    </div>
  );
}

function BomQuantityInput({
  value,
  onCommit,
  className,
}: {
  value: number;
  onCommit: (nextQty: number) => void;
  className: string;
}) {
  const [draft, setDraft] = useState(String(value || 1));

  useEffect(() => {
    setDraft(String(value || 1));
  }, [value]);

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label="Số lượng"
      value={draft}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^0-9]/g, "");
        setDraft(cleaned);
        if (cleaned) {
          const parsed = parseInt(cleaned, 10);
          if (parsed >= 1) onCommit(parsed);
        }
      }}
      onBlur={() => {
        const parsed = Math.max(1, parseInt(draft, 10) || 1);
        setDraft(String(parsed));
        onCommit(parsed);
      }}
      className={className}
    />
  );
}

function AutoResizeTextarea({
  value,
  onChange,
  className,
  placeholder,
  style,
}: any) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, [value]);

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={onChange}
      className={`resize-none overflow-hidden block ${className}`}
      placeholder={placeholder}
      style={{ ...style, height: "auto" }}
      rows={1}
      title="Nhấn để chỉnh sửa"
    />
  );
}

function AutocompleteTextarea({
  value,
  onChange,
  className,
  placeholder,
  suggestions = [],
}: any) {
  const [show, setShow] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, [value]);

  const filtered = suggestions.filter(
    (s: string) =>
      value &&
      s.toLowerCase().includes(value.toLowerCase()) &&
      s.toLowerCase() !== value.toLowerCase(),
  );

  return (
    <div className="relative w-full">
      <textarea
        ref={textareaRef}
        value={value}
        onChange={onChange}
        className={`resize-none overflow-hidden block ${className}`}
        placeholder={placeholder}
        rows={1}
        title="Nhấn để chỉnh sửa"
        onFocus={() => {
          setShow(true);
        }}
        onBlur={() => {
          setTimeout(() => setShow(false), 150); // slight delay to allow click
        }}
        style={{ height: "auto" }}
      />
      {show && filtered.length > 0 && (
        <ul className="absolute z-50 top-full left-0 mt-1 w-72 max-h-48 overflow-y-auto bg-white border border-slate-200 shadow-xl rounded-md py-1 text-sm no-print">
          {filtered.map((s: string, i: number) => (
            <li
              key={i}
              onMouseDown={(e) => {
                e.preventDefault(); // Prevent text blur
                onChange({ target: { value: s } });
                setShow(false);
              }}
              className="px-3 py-2 hover:bg-blue-50 cursor-pointer text-slate-700 text-left"
            >
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ManualDisplay({
  manual,
  setManual,
  renderImages,
  techDrawings,
  manualRef,
  pages,
  setPages,
  headers,
  setHeaders,
  customMaterials,
  bomRowHeight,
  setBomRowHeight,
  onNotify,
}: {
  manual: ProductionManual;
  setManual: React.Dispatch<React.SetStateAction<ProductionManual | null>>;
  renderImages: string[];
  techDrawings: string[];
  manualRef: React.RefObject<HTMLDivElement>;
  pages: PageDef[];
  setPages: React.Dispatch<React.SetStateAction<PageDef[]>>;
  headers: ManualHeaders;
  setHeaders: React.Dispatch<React.SetStateAction<ManualHeaders>>;
  customMaterials: string[];
  bomRowHeight: "compact" | "normal" | "relaxed";
  setBomRowHeight: React.Dispatch<React.SetStateAction<"compact" | "normal" | "relaxed">>;
  onNotify: (message: string, type?: "info" | "success" | "error", undoAction?: () => void) => void;
}) {
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragEnabledId, setDragEnabledId] = useState<string | null>(null);

  const updateHeader = (key: keyof ManualHeaders, value: string) => {
    setHeaders((prev) => ({ ...prev, [key]: value }));
  };

  let sectionCounter = 1;

  const handlePointerDown = (e: React.PointerEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingId(id);
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch (err) {}
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingId) return;

    const container = e.currentTarget as HTMLDivElement;
    const rect = container.getBoundingClientRect();
    let x = ((e.clientX - rect.left) / rect.width) * 100;
    let y = ((e.clientY - rect.top) / rect.height) * 100;

    x = Math.max(0, Math.min(100, x));
    y = Math.max(0, Math.min(100, y));

    updateAnnotation(draggingId, "x", parseFloat(x.toFixed(2)));
    updateAnnotation(draggingId, "y", parseFloat(y.toFixed(2)));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (draggingId) {
      setDraggingId(null);
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch (err) {}
    }
  };

  const updateAnnotation = (
    id: string,
    field: keyof Annotation,
    value: string | number,
  ) => {
    setManual((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        annotations: prev.annotations.map((a) =>
          a.id === id ? { ...a, [field]: value } : a,
        ),
      };
    });
  };

  const addAnnotation = () => {
    const newId = Math.random().toString(36).substring(7);
    const newAnn = {
      id: newId,
      x: 50,
      y: 50,
      label: "Hạng mục mới",
      description: "",
      material: "",
      spec: "",
      note: "",
      quantity: 1,
    };

    setManual((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        annotations: [...prev.annotations, newAnn],
      };
    });

    setPages((prev) => {
      const newPages = [...prev];

      // Add to last BOM page
      const lastBomIndex = newPages.map((p) => p.type).lastIndexOf("BOM");
      if (lastBomIndex !== -1) {
        if (
          newPages[lastBomIndex].annotationIds &&
          newPages[lastBomIndex].annotationIds.length >= 5
        ) {
          newPages.splice(lastBomIndex + 1, 0, {
            id: `page-bom-${Math.random()}`,
            type: "BOM",
            title: "Bảng vật liệu & Quy cách (Tiếp theo)",
            annotationIds: [newId],
          });
        } else {
          newPages[lastBomIndex] = {
            ...newPages[lastBomIndex],
            annotationIds: [
              ...(newPages[lastBomIndex].annotationIds || []),
              newId,
            ],
          };
        }
      } else {
        newPages.push({
          id: `page-bom-new`,
          type: "BOM",
          title: "Bảng vật liệu & Quy cách (BOM)",
          annotationIds: [newId],
        });
      }

      // Add to last RENDER page
      const lastRenderIndex = newPages
        .map((p) => p.type)
        .lastIndexOf("COVER_AND_RENDER");
      if (lastRenderIndex !== -1) {
        if (
          newPages[lastRenderIndex].annotationIds &&
          newPages[lastRenderIndex].annotationIds.length >= 4
        ) {
          newPages.splice(lastRenderIndex + 1, 0, {
            id: `page-render-${Math.random()}`,
            type: "COVER_AND_RENDER",
            title: "Bản vẽ chỉ định (Tiếp theo)",
            annotationIds: [newId],
          });
        } else {
          newPages[lastRenderIndex] = {
            ...newPages[lastRenderIndex],
            annotationIds: [
              ...(newPages[lastRenderIndex].annotationIds || []),
              newId,
            ],
          };
        }
      }

      return newPages;
    });
  };

  const removeAnnotation = (id: string) => {
    const prevManual = manual;
    const prevPages = pages;
    const removed = manual.annotations.find((a) => a.id === id);

    setManual((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        annotations: prev.annotations.filter((a) => a.id !== id),
      };
    });

    setPages((prev) =>
      prev.map((p) => {
        if (
          (p.type === "BOM" || p.type === "COVER_AND_RENDER") &&
          p.annotationIds
        ) {
          return {
            ...p,
            annotationIds: p.annotationIds.filter((annId) => annId !== id),
          };
        }
        return p;
      }),
    );

    onNotify(
      `Đã xóa hạng mục "${removed?.label || "chưa đặt tên"}".`,
      "info",
      () => {
        setManual(prevManual);
        setPages(prevPages);
        onNotify("Đã khôi phục hạng mục BOM.", "success");
      },
    );
  };

  const updateGeneralNotes = (value: string) => {
    setManual((prev) => {
      if (!prev) return prev;
      return { ...prev, generalNotes: value };
    });
  };

  const updateTechnicalSpecs = (value: string) => {
    setManual((prev) => {
      if (!prev) return prev;
      return { ...prev, technicalSpecifications: value };
    });
  };

  const handleReorder = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    if (!manual) return;

    const newAnns = [...manual.annotations];
    const draggedIdx = newAnns.findIndex((a) => a.id === draggedId);
    const targetIdx = newAnns.findIndex((a) => a.id === targetId);

    if (draggedIdx === -1 || targetIdx === -1) return;

    const [draggedItem] = newAnns.splice(draggedIdx, 1);
    newAnns.splice(targetIdx, 0, draggedItem);
    
    const newOrderedIds = newAnns.map(a => a.id);

    setManual({ ...manual, annotations: newAnns });

    setPages((prevPages) => {
      if (newOrderedIds.length === 0) return prevPages;

      const renderPageIndices = prevPages.map((p, i) => p.type === "COVER_AND_RENDER" ? i : -1).filter(i => i !== -1);
      const bomPageIndices = prevPages.map((p, i) => p.type === "BOM" ? i : -1).filter(i => i !== -1);

      const newPages = [...prevPages];
      
      if (renderPageIndices.length > 0) {
        let currentIdIndex = 0;
        renderPageIndices.forEach(pageIdx => {
           const count = newPages[pageIdx].annotationIds?.length || 0;
           newPages[pageIdx] = {
               ...newPages[pageIdx],
               annotationIds: newOrderedIds.slice(currentIdIndex, currentIdIndex + count)
           };
           currentIdIndex += count;
        });
      }

      if (bomPageIndices.length > 0) {
        let currentIdIndex = 0;
        bomPageIndices.forEach(pageIdx => {
           const count = newPages[pageIdx].annotationIds?.length || 0;
           newPages[pageIdx] = {
               ...newPages[pageIdx],
               annotationIds: newOrderedIds.slice(currentIdIndex, currentIdIndex + count)
           };
           currentIdIndex += count;
        });
      }

      return newPages;
    });
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
  };
  
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };
  
  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const draggedId = e.dataTransfer.getData("text/plain");
    if (draggedId) {
      handleReorder(draggedId, targetId);
    }
  };

  const movePage = (index: number, direction: number) => {
    const newPages = [...pages];
    const targetIndex = index + direction;
    if (targetIndex >= 0 && targetIndex < newPages.length) {
      [newPages[index], newPages[targetIndex]] = [
        newPages[targetIndex],
        newPages[index],
      ];
      setPages(newPages);
    }
  };

  const deletePage = (id: string) => {
    const prevPages = pages;
    const idx = pages.findIndex((p) => p.id === id);
    setPages(pages.filter((p) => p.id !== id));
    onNotify(
      `Đã xóa trang ${idx >= 0 ? idx + 1 : ""}.`,
      "info",
      () => {
        setPages(prevPages);
        onNotify("Đã khôi phục trang vừa xóa.", "success");
      },
    );
  };

  const PageHeader = () => (
    <div className="bg-ink text-surface p-6 flex justify-between items-start shrink-0">
      <div className="flex-1 mr-8">
        <AutoResizeTextarea
          value={headers.title}
          onChange={(e: any) => updateHeader("title", e.target.value)}
          className="text-2xl font-bold tracking-tight bg-transparent border-b border-transparent hover:border-surface/30 focus:border-accent-border focus:outline-none w-full text-surface leading-tight"
        />
        <AutoResizeTextarea
          value={headers.subtitle}
          onChange={(e: any) => updateHeader("subtitle", e.target.value)}
          className="text-surface/75 mt-1 text-base bg-transparent border-b border-transparent hover:border-surface/30 focus:border-accent-border focus:outline-none w-full leading-tight"
        />
      </div>
      <div className="text-right w-64">
        <AutoResizeTextarea
          value={headers.envLabel}
          onChange={(e: any) => updateHeader("envLabel", e.target.value)}
          className="text-xs text-surface/75 uppercase tracking-wider font-semibold bg-transparent border-b border-transparent hover:border-surface/30 focus:border-accent-border focus:outline-none w-full text-right leading-tight"
        />
        <AutoResizeTextarea
          value={headers.envValue}
          onChange={(e: any) => updateHeader("envValue", e.target.value)}
          className="text-lg font-medium text-accent-border bg-transparent border-b border-transparent hover:border-surface/30 focus:border-accent-border focus:outline-none w-full text-right leading-tight"
        />
      </div>
    </div>
  );

  return (
    <div
      className="overflow-x-auto pb-8 -mx-4 sm:mx-0 px-4 sm:px-0 flex flex-col gap-8 items-center printable-container"
      ref={manualRef}
    >
      {pages.map((page, pageIndex) => (
        <div key={page.id} className="relative group flex shrink-0 printable-page-wrapper">
          <div
            className="paper-sheet relative printable-page w-[1123px] h-[794px] bg-white text-ink shadow-xl rounded-lg border border-line flex flex-col shrink-0 overflow-hidden"
          >
            <PageHeader />

            <div className={`flex-1 flex flex-col min-h-0 ${page.type === "BOM" ? "p-4" : "p-8"}`}>
            {/* RENDER PAGE */}
            {page.type === "COVER_AND_RENDER" && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex justify-between items-center mb-4 shrink-0">
                  <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2 flex-1">
                    <AutoResizeTextarea
                      value={headers.section1}
                      onChange={(e: any) =>
                        updateHeader("section1", e.target.value)
                      }
                      className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none w-full"
                    />
                  </h3>
                  <div className="flex items-center gap-4 no-print">
                    <span className="text-xs text-ink-muted">
                      Kéo thả các điểm đánh dấu để thay đổi vị trí
                    </span>
                    <button
                      type="button"
                      onClick={addAnnotation}
                      className="flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover bg-accent-soft border border-accent-border px-3 py-1.5 rounded-lg transition-tactile"
                    >
                      <Plus className="w-3.5 h-3.5" /> Thêm hạng mục
                    </button>
                  </div>
                </div>

                <div className="flex gap-6 flex-1 min-h-0">
                  {/* Image Area */}
                  <div className="w-2/3 relative border border-line bg-canvas flex flex-col items-center justify-center p-4 min-h-0 overflow-hidden gap-2">
                    {renderImages.length > 1 && (
                      <div className="no-print self-end flex items-center gap-1.5 text-xs">
                        <span className="text-ink-muted">Ảnh góc nhìn:</span>
                        <select
                          aria-label="Chọn ảnh Render cho trang này"
                          value={page.renderIndex ?? 0}
                          onChange={(e) => {
                            const nextIdx = Number(e.target.value) || 0;
                            setPages((prev) =>
                              prev.map((p) =>
                                p.id === page.id ? { ...p, renderIndex: nextIdx } : p,
                              ),
                            );
                          }}
                          className="rounded-md border border-line-strong bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-accent"
                        >
                          {renderImages.map((_, rIdx) => (
                            <option key={rIdx} value={rIdx}>
                              Ảnh Render #{rIdx + 1}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div
                      className="relative touch-none inline-block max-w-full max-h-full"
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerLeave={handlePointerUp}
                    >
                      <img
                        src={renderImages[page.renderIndex ?? 0] || renderImages[0]}
                        alt={`Annotated Render ${(page.renderIndex ?? 0) + 1}`}
                        className="max-w-full max-h-[580px] w-auto h-auto block pointer-events-none"
                      />
                      {page.annotationIds?.map((id) => {
                        const ann = manual.annotations.find((a) => a.id === id);
                        const index = manual.annotations.findIndex(
                          (a) => a.id === id,
                        );
                        if (!ann) return null;
                        return (
                          <div
                            key={ann.id}
                            className="absolute group"
                            style={{
                              left: `${ann.x}%`,
                              top: `${ann.y}%`,
                              transform: "translate(-50%, -50%)",
                              zIndex: draggingId === ann.id ? 50 : 10,
                            }}
                          >
                            <div
                              className={`relative z-10 w-6 h-6 text-xs bg-accent text-accent-ink rounded-full flex items-center justify-center font-bold font-mono tabular-nums shadow-sm border border-surface cursor-move transition-transform ${draggingId === ann.id ? "scale-110 ring-2 ring-accent-border" : "hover:scale-110"}`}
                              onPointerDown={(e) =>
                                handlePointerDown(e, ann.id)
                              }
                            >
                              {index + 1}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Annotations List */}
                  <div className="w-1/3 pr-2 space-y-2">
                    {page.annotationIds?.map((id) => {
                      const ann = manual.annotations.find((a) => a.id === id);
                      const index = manual.annotations.findIndex(
                        (a) => a.id === id,
                      );
                      if (!ann) return null;
                      return (
                        <div
                          key={ann.id}
                          draggable={dragEnabledId === ann.id}
                          onDragStart={(e) => handleDragStart(e, ann.id)}
                          onDragOver={handleDragOver}
                          onDrop={(e) => handleDrop(e, ann.id)}
                          className={`flex gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 group hover:shadow-md transition-shadow ${dragEnabledId === ann.id ? "opacity-50" : ""}`}
                        >
                          <div
                            className="cursor-move text-slate-400 hover:text-slate-600 self-start mt-0.5 -ml-1 shrink-0 no-print"
                            title="Kéo thả để sắp xếp"
                            onPointerDown={() => setDragEnabledId(ann.id)}
                            onPointerUp={() => setDragEnabledId(null)}
                            onMouseLeave={() => setDragEnabledId(null)}
                          >
                            <GripVertical className="w-4 h-4" />
                          </div>
                          <div className="w-5 h-5 shrink-0 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center font-bold text-[10px] mt-0.5">
                            {index + 1}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-start gap-1">
                              <AutoResizeTextarea
                                value={ann.label}
                                onChange={(e: any) =>
                                  updateAnnotation(
                                    ann.id,
                                    "label",
                                    e.target.value,
                                  )
                                }
                                className="w-full font-bold text-slate-800 text-sm bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none"
                                placeholder="Tên hạng mục"
                              />
                              <button
                                type="button"
                                onClick={() => removeAnnotation(ann.id)}
                                aria-label={`Xóa hạng mục ${ann.label || index + 1}`}
                                title="Xóa hạng mục"
                                className="text-ink-muted hover:text-danger transition-tactile p-1 no-print shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <AutocompleteTextarea
                              value={ann.description}
                              onChange={(e: any) =>
                                updateAnnotation(
                                  ann.id,
                                  "description",
                                  e.target.value,
                                )
                              }
                              suggestions={customMaterials}
                              className="w-full text-xs text-ink-secondary bg-transparent border border-transparent hover:border-line-strong focus:border-accent focus:outline-none rounded mt-0.5"
                              placeholder="Mô tả..."
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TECH PAGE */}
            {page.type === "TECH" && page.techIndex !== undefined && (
              <div className="flex-1 flex flex-col h-full min-h-0 relative group">
                <h3 className="text-xl font-bold text-slate-800 mb-4 shrink-0">
                  <AutoResizeTextarea
                    value={page.title || headers.sectionTech}
                    onChange={(e: any) => {
                      const newPages = [...pages];
                      newPages[pageIndex] = {
                        ...newPages[pageIndex],
                        title: e.target.value,
                      };
                      setPages(newPages);
                    }}
                    className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none w-full"
                  />
                </h3>
                <div className="flex-1 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center min-h-0 relative">
                  {techDrawings[page.techIndex]?.startsWith("data:image") ? (
                    <TransformWrapper wheel={{ disabled: true }} doubleClick={{ disabled: true }} minScale={0.1} initialScale={1}>
                      {({ zoomIn, zoomOut, resetTransform }) => (
                        <React.Fragment>
                          <div className="absolute top-4 right-4 z-10 flex gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity no-print">
                            <button type="button" onClick={() => zoomIn()} aria-label="Phóng to bản vẽ" className="bg-surface p-2 text-ink-secondary border border-line rounded-md shadow hover:bg-surface-subtle cursor-pointer" title="Phóng to">
                              <ZoomIn className="w-5 h-5"/>
                            </button>
                            <button type="button" onClick={() => zoomOut()} aria-label="Thu nhỏ bản vẽ" className="bg-surface p-2 text-ink-secondary border border-line rounded-md shadow hover:bg-surface-subtle cursor-pointer" title="Thu nhỏ">
                              <ZoomOut className="w-5 h-5"/>
                            </button>
                            <button type="button" onClick={() => resetTransform()} aria-label="Đặt lại khung nhìn" className="bg-surface p-2 text-ink-secondary border border-line rounded-md shadow hover:bg-surface-subtle cursor-pointer" title="Đặt lại">
                              <Maximize className="w-5 h-5"/>
                            </button>
                          </div>
                          <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }} contentStyle={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <img
                              src={techDrawings[page.techIndex]}
                              alt={`Technical Drawing`}
                              className="max-w-full max-h-[650px] w-auto h-auto block"
                            />
                          </TransformComponent>
                        </React.Fragment>
                      )}
                    </TransformWrapper>
                  ) : (
                    <div className="p-8 text-center flex flex-col items-center justify-center">
                      <FileText className="w-16 h-16 text-slate-400 mb-4" />
                      <p className="text-slate-600 font-medium">
                        Tài liệu PDF (Không thể hiển thị trực tiếp trong ảnh
                        xuất)
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* BOM PAGE */}
            {page.type === "BOM" && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex justify-between items-center mb-2 shrink-0">
                  <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2 flex-1">
                    <AutoResizeTextarea
                      value={page.title}
                      onChange={(e: any) => {
                        const newPages = [...pages];
                        newPages[pageIndex].title = e.target.value;
                        setPages(newPages);
                      }}
                      className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none w-full"
                    />
                  </h3>
                  <div className="flex items-center gap-2 no-print shrink-0">
                    <select
                      value={bomRowHeight}
                      onChange={(e: any) => setBomRowHeight(e.target.value)}
                      className="text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-md px-2 py-1.5 outline-none hover:bg-slate-50 cursor-pointer"
                      title="Chiều cao hàng"
                    >
                      <option value="compact">Hàng nhỏ</option>
                      <option value="normal">Hàng vừa</option>
                      <option value="relaxed">Hàng lớn</option>
                    </select>
                    <button
                      onClick={addAnnotation}
                      className="flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700 bg-blue-50 px-3 py-1.5 rounded-md transition-colors"
                    >
                      <Plus className="w-4 h-4" /> Thêm hạng mục
                    </button>
                  </div>
                </div>

                <div className="flex-1 rounded-lg border border-slate-200 overflow-hidden flex flex-col">
                  <table className="w-full text-left text-[13px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-2 py-1.5 w-[20%]">
                          <AutoResizeTextarea
                            value={headers.col1}
                            onChange={(e: any) =>
                              updateHeader("col1", e.target.value)
                            }
                            className="bg-transparent w-full font-semibold outline-none hover:bg-slate-200 rounded px-1"
                          />
                        </th>
                        <th className="px-2 py-1.5 w-[10%] text-center">
                          <AutoResizeTextarea
                            value={headers.colQuantity}
                            onChange={(e: any) =>
                              updateHeader("colQuantity", e.target.value)
                            }
                            className="bg-transparent w-full font-semibold outline-none hover:bg-slate-200 rounded px-1 text-center"
                          />
                        </th>
                        <th className="px-2 py-1.5 w-[20%]">
                          <AutoResizeTextarea
                            value={headers.col2}
                            onChange={(e: any) =>
                              updateHeader("col2", e.target.value)
                            }
                            className="bg-transparent w-full font-semibold outline-none hover:bg-slate-200 rounded px-1"
                          />
                        </th>
                        <th className="px-2 py-1.5 w-[25%]">
                          <AutoResizeTextarea
                            value={headers.col3}
                            onChange={(e: any) =>
                              updateHeader("col3", e.target.value)
                            }
                            className="bg-transparent w-full font-semibold outline-none hover:bg-slate-200 rounded px-1"
                          />
                        </th>
                        <th className="px-2 py-1.5 w-[20%]">
                          <AutoResizeTextarea
                            value={headers.col4}
                            onChange={(e: any) =>
                              updateHeader("col4", e.target.value)
                            }
                            className="bg-transparent w-full font-semibold outline-none hover:bg-slate-200 rounded px-1"
                          />
                        </th>
                        <th className="px-2 py-1.5 w-[5%] no-print"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {page.annotationIds?.map((id) => {
                        const ann = manual.annotations.find((a) => a.id === id);
                        const globalIndex = manual.annotations.findIndex(
                          (a) => a.id === id,
                        );
                        if (!ann) return null;
                        
                        const trPy = bomRowHeight === "compact" ? "py-1" : bomRowHeight === "relaxed" ? "py-4" : "py-2.5";
                        const tdClass = `px-2 ${trPy} align-top`;
                        const tdMidClass = `px-2 ${trPy} align-middle`;

                        return (
                          <tr
                            key={ann.id}
                            draggable={dragEnabledId === ann.id}
                            onDragStart={(e) => handleDragStart(e, ann.id)}
                            onDragOver={handleDragOver}
                            onDrop={(e) => handleDrop(e, ann.id)}
                            className={`hover:bg-slate-50/50 transition-colors group ${dragEnabledId === ann.id ? "opacity-50" : ""}`}
                          >
                            <td className={`${tdClass} w-[20%]`}>
                              <div className="flex items-start gap-1">
                                <div
                                  className="cursor-move text-slate-400 hover:text-slate-600 mt-1.5 -ml-2 shrink-0 no-print"
                                  title="Kéo thả để sắp xếp"
                                  onPointerDown={() => setDragEnabledId(ann.id)}
                                  onPointerUp={() => setDragEnabledId(null)}
                                  onMouseLeave={() => setDragEnabledId(null)}
                                >
                                  <GripVertical className="w-4 h-4" />
                                </div>
                                <span className="w-5 h-5 shrink-0 bg-accent-soft text-accent rounded-full flex items-center justify-center font-bold font-mono tabular-nums text-xs mt-1">
                                  {globalIndex + 1}
                                </span>
                                <AutoResizeTextarea
                                  value={ann.label}
                                  onChange={(e: any) =>
                                    updateAnnotation(
                                      ann.id,
                                      "label",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full bg-transparent border border-transparent hover:border-line focus:border-accent focus:bg-surface rounded p-1 outline-none font-medium text-ink"
                                />
                              </div>
                            </td>
                            <td className={`${tdClass} text-center w-[10%]`}>
                              <BomQuantityInput
                                value={ann.quantity || 1}
                                onCommit={(nextQty) =>
                                  updateAnnotation(ann.id, "quantity", nextQty)
                                }
                                className="w-full bg-transparent border border-transparent hover:border-line focus:border-accent focus:bg-surface rounded p-1 outline-none text-ink text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className={`${tdClass} w-[20%]`}>
                              <AutoResizeTextarea
                                value={ann.spec || ""}
                                onChange={(e: any) =>
                                  updateAnnotation(
                                    ann.id,
                                    "spec",
                                    e.target.value,
                                  )
                                }
                                placeholder="W × H × D..."
                                className="w-full bg-transparent border border-transparent hover:border-line focus:border-accent focus:bg-surface rounded p-1 outline-none text-ink-secondary font-mono tabular-nums text-xs"
                              />
                            </td>
                            <td className={`${tdClass} w-[25%]`}>
                              <AutocompleteTextarea
                                value={ann.description || ""}
                                onChange={(e: any) =>
                                  updateAnnotation(
                                    ann.id,
                                    "description",
                                    e.target.value,
                                  )
                                }
                                suggestions={customMaterials}
                                className="w-full bg-transparent border border-transparent hover:border-line focus:border-accent focus:bg-surface rounded p-1 outline-none text-ink-secondary"
                              />
                            </td>
                            <td className={`${tdClass} w-[20%]`}>
                              <AutoResizeTextarea
                                value={ann.note || ""}
                                onChange={(e: any) =>
                                  updateAnnotation(
                                    ann.id,
                                    "note",
                                    e.target.value,
                                  )
                                }
                                className="w-full bg-transparent border border-transparent hover:border-line focus:border-accent focus:bg-surface rounded px-1 outline-none text-ink-muted text-xs"
                              />
                            </td>
                            <td className={`${tdMidClass} text-center w-[5%] no-print`}>
                              <button
                                type="button"
                                onClick={() => removeAnnotation(ann.id)}
                                aria-label={`Xóa hạng mục ${ann.label || globalIndex + 1}`}
                                className="text-ink-muted hover:text-danger opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 p-1 rounded transition-tactile"
                                title="Xóa hạng mục"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TECH SPECS PAGE */}
            {page.type === "TECH_SPECS" && (
              <div className="flex-1 flex flex-col h-full min-h-0">
                <h3 className="text-xl font-bold text-slate-800 mb-4 shrink-0">
                  <AutoResizeTextarea
                    value={headers.sectionTechSpecs}
                    onChange={(e: any) =>
                      updateHeader("sectionTechSpecs", e.target.value)
                    }
                    className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none w-full"
                  />
                </h3>
                <div className="bg-accent-soft/50 border border-accent-border rounded-xl p-6 flex-1 min-h-0">
                  <AutoResizeTextarea
                    value={manual.technicalSpecifications || ''}
                    onChange={(e: any) => updateTechnicalSpecs(e.target.value)}
                    className="w-full bg-transparent border border-transparent hover:border-accent-border focus:border-accent focus:bg-surface rounded p-2 outline-none text-ink leading-relaxed resize-none"
                  />
                </div>
              </div>
            )}

            {/* NOTES PAGE */}
            {page.type === "NOTES" && (
              <div className="flex-1 flex flex-col h-full min-h-0">
                <h3 className="text-xl font-bold text-ink mb-4 shrink-0">
                  <AutoResizeTextarea
                    value={headers.section3}
                    onChange={(e: any) =>
                      updateHeader("section3", e.target.value)
                    }
                    className="bg-transparent border-b border-transparent hover:border-line-strong focus:border-accent focus:outline-none w-full"
                  />
                </h3>
                <div className="bg-warning-soft border border-warning-border rounded-xl p-6 flex-1 min-h-0">
                  <AutoResizeTextarea
                    value={manual.generalNotes}
                    onChange={(e: any) => updateGeneralNotes(e.target.value)}
                    className="w-full bg-transparent border border-transparent hover:border-warning-border focus:border-warning focus:bg-surface rounded p-2 outline-none text-ink leading-relaxed resize-none"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="w-full text-center text-ink-muted font-mono tabular-nums text-xs shrink-0 pb-4">
            <p>
              Trang {pageIndex + 1}/{pages.length}
            </p>
          </div>
        </div>

        {/* Page Controls (Hidden in Print, revealed on hover or keyboard focus) */}
        <div className="absolute right-3 top-3 flex gap-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity no-print z-50">
          <button
            type="button"
            onClick={() => movePage(pageIndex, -1)}
            disabled={pageIndex === 0}
            aria-label={`Di chuyển trang ${pageIndex + 1} lên`}
            title="Di chuyển trang lên"
            className="p-2 bg-surface border border-line rounded-lg shadow-float hover:bg-surface-subtle text-ink disabled:opacity-30 transition-tactile"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => movePage(pageIndex, 1)}
            disabled={pageIndex === pages.length - 1}
            aria-label={`Di chuyển trang ${pageIndex + 1} xuống`}
            title="Di chuyển trang xuống"
            className="p-2 bg-surface border border-line rounded-lg shadow-float hover:bg-surface-subtle text-ink disabled:opacity-30 transition-tactile"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => deletePage(page.id)}
            aria-label={`Xóa trang ${pageIndex + 1}`}
            title="Xóa trang"
            className="p-2 bg-surface border border-line rounded-lg shadow-float hover:bg-danger-soft text-danger transition-tactile"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
      ))}
    </div>
  );
}
