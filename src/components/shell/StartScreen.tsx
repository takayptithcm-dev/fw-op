import React, { useMemo, useState } from "react";
import { BoothSheet } from "./BoothSheet";
import {
  ArrowRight,
  BookOpen,
  Box,
  Clock,
  FolderOpen,
  Grid2x2,
  Home,
  Layers,
  List,
  Loader2,
  MoreHorizontal,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { RecentFile } from "../../utils/recentFiles";
import { timeAgoVi } from "../../utils/recentFiles";

export interface StartScreenProps {
  recents: RecentFile[];
  onOpen3D: () => void;
  onOpenProject: () => void;
  onDemo3D: () => void;
  onDropFiles: (files: File[], dt: DataTransfer) => void;
  onOpenRecent: (rec: RecentFile) => void;
  onRemoveRecent: (rec: RecentFile) => void;
  onClearRecents: () => void;
  onOpenMaterials: () => void;
  onOpenKnowledge: () => void;
  /** Panel lập BOM từ ảnh render (giữ nguyên logic cũ của App) */
  bomPanel: React.ReactNode;
  /** Phiên 3D đang tạm lưu (nếu có) */
  current3D?: { name: string; detail: string; thumb?: string; onResume: () => void; onBom?: () => void; onDismiss?: () => void } | null;
  loading3D?: boolean;
  supported3D: string;
}

type Section = "home" | "recent";

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STEPS: Array<[string, string]> = [
  ["Mở file 3D", "File SketchUp, Rhino, FBX, OBJ, STL… App tự tính kích thước."],
  ["Gắn quy cách", "Bấm vào từng khối, chọn mẫu: ván, formex, khung sắt, hộp đèn…"],
  ["Xuất cho xưởng", "Bản vẽ kỹ thuật A4 (PDF) và bộ bản vẽ AutoCAD (DXF, PDF)."],
];

export default function StartScreen(props: StartScreenProps) {
  const [section, setSection] = useState<Section>("home");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const filteredRecents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return props.recents.filter((r) => !q || r.name.toLowerCase().includes(q));
  }, [props.recents, query]);

  const NavItem = ({ id, icon, label, count }: { id: Section; icon: React.ReactNode; label: string; count?: number }) => (
    <button
      type="button"
      onClick={() => setSection(id)}
      aria-current={section === id ? "page" : undefined}
      className={`w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[7px] text-[13.5px] transition-tactile ${
        section === id ? "bg-accent-soft text-ink font-semibold" : "text-ink-secondary hover:bg-surface-hover hover:text-ink"
      }`}
    >
      <span className={`w-4 h-4 flex items-center justify-center ${section === id ? "text-accent" : "text-ink-muted"}`}>{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      {count !== undefined && count > 0 && <span className="text-xs tabular-nums text-ink-muted">{count}</span>}
    </button>
  );

  const RecentCard = ({ rec }: { rec: RecentFile }) => (
    <div className="group relative">
      <button
        type="button"
        onClick={() => props.onOpenRecent(rec)}
        className="w-full text-left rounded-[10px] border border-line bg-surface hover:border-accent-border transition-tactile overflow-hidden"
        title={rec.handle ? `Mở lại ${rec.name}` : `Chọn lại file ${rec.name}`}
      >
        <div className="aspect-[4/3] bg-surface-subtle border-b border-line flex items-center justify-center overflow-hidden">
          {rec.thumb ? (
            <img src={rec.thumb} alt="" className="w-full h-full object-contain" />
          ) : (
            <Box className="w-8 h-8 text-ink-muted/60" />
          )}
        </div>
        <div className="px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[13.5px] font-semibold text-ink truncate">{rec.name}</span>
          </div>
          <div className="mt-0.5 text-xs text-ink-muted truncate">
            {timeAgoVi(rec.openedAt)} · {rec.meta || formatSize(rec.size)}
          </div>
        </div>
      </button>
      <button
        type="button"
        onClick={() => setMenuFor(menuFor === rec.id ? null : rec.id)}
        className="absolute top-2 right-2 w-8 h-8 max-lg:w-10 max-lg:h-10 rounded-[7px] bg-surface border border-line shadow-float lg:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 flex items-center justify-center text-ink-muted hover:text-ink"
        aria-label={`Tuỳ chọn cho ${rec.name}`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {menuFor === rec.id && (
        <div className="absolute top-11 max-lg:top-[52px] right-2 z-10 w-48 p-1 rounded-[8px] bg-surface border border-line-strong shadow-float">
          <button
            type="button"
            onClick={() => {
              setMenuFor(null);
              props.onRemoveRecent(rec);
            }}
            className="w-full flex items-center gap-2 px-2.5 h-9 rounded-md text-[13px] text-ink hover:bg-surface-hover"
          >
            <X className="w-3.5 h-3.5 text-ink-muted" /> Xoá khỏi danh sách
          </button>
        </div>
      )}
    </div>
  );

  const RecentRow = ({ rec }: { rec: RecentFile }) => (
    <div className="group flex items-center gap-3 px-3 h-14 border-b border-line last:border-b-0 hover:bg-surface-subtle">
      <button type="button" onClick={() => props.onOpenRecent(rec)} className="flex-1 flex items-center gap-3 min-w-0 text-left">
        <div className="w-10 h-8 rounded border border-line bg-surface-sunken overflow-hidden flex items-center justify-center shrink-0">
          {rec.thumb ? <img src={rec.thumb} alt="" className="w-full h-full object-cover" /> : <Box className="w-4 h-4 text-ink-muted" />}
        </div>
        <span className="text-[13px] text-ink truncate flex-1">{rec.name}</span>
        <span className="w-60 text-xs text-ink-muted truncate hidden md:block">{rec.meta || "—"}</span>
        <span className="w-20 text-xs text-ink-muted tabular-nums text-right max-sm:hidden">{formatSize(rec.size)}</span>
        <span className="w-24 text-xs text-ink-muted text-right">{timeAgoVi(rec.openedAt)}</span>
      </button>
      <button
        type="button"
        onClick={() => props.onRemoveRecent(rec)}
        className="w-8 h-8 max-lg:w-10 max-lg:h-10 rounded-[7px] flex items-center justify-center text-ink-muted lg:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-hover hover:text-ink"
        aria-label={`Xoá ${rec.name} khỏi danh sách`}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const RecentSection = ({ limit }: { limit?: number }) => {
    const list = limit ? filteredRecents.slice(0, limit) : filteredRecents;
    return (
      <section aria-labelledby="recent-heading">
        <div className="flex items-center gap-3 mb-3">
          <h2 id="recent-heading" className="text-[17px] font-semibold text-ink">Gần đây</h2>
          <div className="flex-1" />
          <label className="relative hidden sm:block">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm file…"
              aria-label="Tìm file gần đây"
              className="field !w-56 !pl-9"
            />
          </label>
          <div className="seg" role="group" aria-label="Kiểu hiện danh sách">
            {([["grid", "Dạng lưới", Grid2x2], ["list", "Dạng danh sách", List]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => setView(id)} aria-pressed={view === id} aria-label={label} title={label} className={view === id ? "picked" : ""}>
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-line-strong px-6 py-12 text-center">
            <Clock className="w-6 h-6 mx-auto text-ink-muted/70" />
            <p className="mt-2 text-[14px] text-ink-secondary">
              {props.recents.length === 0 ? "Chưa có file nào. File bạn mở sẽ hiện ở đây để mở lại nhanh." : "Không có file nào khớp."}
            </p>
          </div>
        ) : view === "grid" ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {list.map((rec) => (
              <React.Fragment key={rec.id}>{RecentCard({ rec })}</React.Fragment>
            ))}
          </div>
        ) : (
          <div className="rounded-[10px] border border-line bg-surface overflow-hidden">
            {list.map((rec) => (
              <React.Fragment key={rec.id}>{RecentRow({ rec })}</React.Fragment>
            ))}
          </div>
        )}
        {limit && filteredRecents.length > limit && (
          <button type="button" onClick={() => setSection("recent")} className="mt-4 text-[13.5px] font-semibold text-accent hover:underline">
            Xem tất cả {filteredRecents.length} file
          </button>
        )}
      </section>
    );
  };

  return (
    <div
      className="relative flex flex-1 min-h-0"
      onDragEnter={(e) => {
        if (Array.from(e.dataTransfer.types).includes("Files")) setDragging(true);
      }}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length) props.onDropFiles(files, e.dataTransfer);
      }}
    >
      {/* Sidebar */}
      <aside className="hidden md:flex w-[216px] shrink-0 flex-col gap-0.5 px-3 py-4 border-r border-line bg-surface" aria-label="Điều hướng trang chủ">
        {NavItem({ id: "home", icon: <Home className="w-4 h-4" />, label: "Trang chủ" })}
        {NavItem({ id: "recent", icon: <Clock className="w-4 h-4" />, label: "Gần đây", count: props.recents.length })}
        <h2 className="mt-5 px-2.5 pb-1.5 text-xs font-semibold tracking-normal text-ink-muted">Thư viện của xưởng</h2>
        {(
          [
            [Layers, "Vật liệu chuẩn", props.onOpenMaterials],
            [BookOpen, "Quy cách sản xuất", props.onOpenKnowledge],
            [FolderOpen, "Mở dự án (.json)", props.onOpenProject],
          ] as const
        ).map(([Icon, label, onClick]) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[7px] text-[13.5px] text-ink-secondary hover:bg-surface-hover hover:text-ink transition-tactile"
          >
            <Icon className="w-4 h-4 text-ink-muted" /> {label}
          </button>
        ))}
      </aside>

      {/* Content */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-10 pt-6 lg:pt-9 pb-24 space-y-9">
          {section === "home" && (
            <>
              <div className="space-y-4">
                {props.current3D && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[10px] border border-accent-border bg-accent-soft p-3">
                    <div className="w-16 h-12 rounded-md bg-surface border border-line overflow-hidden shrink-0 flex items-center justify-center">
                      {props.current3D.thumb ? <img src={props.current3D.thumb} alt="" className="w-full h-full object-contain" /> : <Box className="w-5 h-5 text-ink-muted" />}
                    </div>
                    <div className="min-w-0 flex-1 basis-40">
                      <div className="text-xs text-ink-secondary">Mô hình 3D đang mở</div>
                      <div className="text-[14px] font-semibold text-ink truncate">{props.current3D.name}</div>
                      <div className="text-xs text-ink-secondary truncate">{props.current3D.detail}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 max-sm:w-full">
                      <button type="button" onClick={props.current3D.onResume} className="btn btn-main max-sm:flex-1">
                        Quay lại mô hình <ArrowRight />
                      </button>
                      {props.current3D.onDismiss && (
                        <button type="button" onClick={props.current3D.onDismiss} title="Đóng mô hình này" aria-label="Đóng mô hình 3D đang mở" className="btn btn-bare btn-icon">
                          <X />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <section
                  aria-labelledby="open-heading"
                  className={`drawing-sheet rounded-[12px] border border-line-strong grid items-center overflow-hidden ${props.recents.length ? "lg:grid-cols-[minmax(0,1fr)_300px]" : "lg:grid-cols-[minmax(0,1fr)_400px]"}`}
                >
                  <div className={`p-6 lg:pr-2 ${props.recents.length ? "sm:p-7" : "sm:p-9"}`}>
                    <h1 id="open-heading" className="text-[26px] sm:text-[30px] leading-[1.18] font-semibold tracking-[-0.02em] text-ink">
                      {props.current3D ? "Mở mô hình khác" : "Mở mô hình gian hàng"}
                    </h1>
                    <p className="mt-3 max-w-[44ch] text-[15px] leading-relaxed text-ink-secondary text-pretty">
                      Kéo file 3D thả vào đây, hoặc chọn từ máy. File được đọc ngay trên máy bạn.
                    </p>
                    <div className="mt-6 flex flex-wrap gap-2.5">
                      <button type="button" onClick={props.onOpen3D} className="btn btn-main !min-h-11 !px-5 !text-[14.5px] max-sm:w-full">
                        {props.loading3D ? <Loader2 className="animate-spin" /> : <Upload />}
                        {props.loading3D ? "Đang đọc file…" : "Chọn file 3D"}
                      </button>
                      <button type="button" onClick={props.onDemo3D} className="btn btn-line !min-h-11 !px-4 !text-[14.5px] max-sm:w-full">
                        Xem thử booth mẫu
                      </button>
                    </div>
                    <p className="mt-5 max-w-[52ch] text-xs text-ink-muted text-pretty">Đọc được: {props.supported3D}</p>
                  </div>
                  <BoothSheet className="w-full max-w-[400px] justify-self-center max-lg:hidden" />
                </section>
              </div>

              {props.recents.length === 0 ? (
                <section aria-labelledby="steps-heading">
                  <h2 id="steps-heading" className="text-[17px] font-semibold text-ink">Từ file 3D đến file cho xưởng</h2>
                  <ol className="mt-4 grid sm:grid-cols-3 gap-x-8 gap-y-5">
                    {STEPS.map(([title, text], i) => (
                      <li key={title} className="flex gap-3 border-t border-line-strong pt-4">
                        <span className="w-6 h-6 shrink-0 rounded-full bg-bar text-bar-ink text-xs font-semibold flex items-center justify-center" aria-hidden="true">{i + 1}</span>
                        <div>
                          <div className="text-[14.5px] font-semibold text-ink">{title}</div>
                          <p className="mt-1 text-[13.5px] leading-relaxed text-ink-secondary text-pretty">{text}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              ) : (
                RecentSection({ limit: 8 })
              )}
              <nav aria-label="Thư viện của xưởng" className="md:hidden grid gap-2">
                <button type="button" onClick={props.onOpenMaterials} className="btn btn-line justify-start"><Layers /> Vật liệu chuẩn</button>
                <button type="button" onClick={props.onOpenKnowledge} className="btn btn-line justify-start"><BookOpen /> Quy cách sản xuất</button>
              </nav>
            </>
          )}

          {section === "recent" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-[24px] font-semibold text-ink">File đã mở</h1>
                <div className="flex items-center gap-2">
                  {props.recents.length > 0 && (
                    <button type="button" onClick={props.onClearRecents} className="btn btn-stop">
                      <Trash2 /> Xoá danh sách
                    </button>
                  )}
                  <button type="button" onClick={props.onOpen3D} className="btn btn-main"><Upload /> Mở file 3D</button>
                </div>
              </div>
              {RecentSection({})}
            </>
          )}
        </div>
      </main>

      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-40 rounded-[12px] border-2 border-dashed border-accent bg-accent-soft/90 flex items-center justify-center">
          <div className="text-center px-6">
            <Upload className="w-8 h-8 mx-auto text-accent" />
            <div className="mt-3 text-[18px] font-semibold text-ink">Thả file để mở</div>
            <div className="mt-1 text-[13.5px] text-ink-secondary">{props.supported3D}</div>
          </div>
        </div>
      )}
    </div>
  );
}
