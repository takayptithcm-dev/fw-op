import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import type { TitleInfo } from "../../utils/cad/sheet";
import type { Notice, Work } from "./studioState";

export interface ShellItem {
  id: string;
  title: string;
  sub: string;
  warn?: boolean;
}

interface Props {
  name: string;
  /** Dòng nhỏ cạnh tên, ví dụ số tờ */
  count: string;
  darkStudio: boolean;
  /** Danh sách bên trái; màn hình nhỏ thành ô chọn */
  items: ShellItem[];
  itemsLabel: string;
  activeId: string;
  onPick: (id: string) => void;
  switcher?: ReactNode;
  actions: ReactNode;
  notice: Notice | null;
  warnings: string[];
  work: Work;
  words: { working: string; failed: string; stopped: string; retry: string };
  onStop: () => void;
  onRetry: () => void;
  panel: ReactNode;
  panelLabel: string;
  onBack: () => void;
  onClose: () => void;
  /** Hình đang xem; bỏ trống khi chưa có gì */
  children?: ReactNode;
}

/** Khung chung của các màn hình xem trước bản vẽ: danh sách, hình, thiết lập, tiến độ */
export function StudioShell(p: Props) {
  const { items, activeId, onPick, onBack, work } = p;
  const [open, setOpen] = useState(false);
  const index = Math.max(0, items.findIndex((i) => i.id === activeId));
  const go = useCallback((i: number) => items[i] && onPick(items[i].id), [items, onPick]);

  const root = useRef<HTMLDivElement>(null);
  useDialogFocus(root, true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement | null;
      const typing = at?.tagName === "INPUT" || at?.tagName === "TEXTAREA" || at?.tagName === "SELECT";
      if (e.key === "Escape") {
        if (typing) at!.blur();
        else if (open) setOpen(false);
        else onBack();
      } else if (!typing && e.key === "ArrowLeft") go(index - 1);
      else if (!typing && e.key === "ArrowRight") go(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index, onBack, open]);

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={p.name}
      className={`fixed inset-0 z-[95] flex flex-col overflow-hidden bg-canvas text-ink ${p.darkStudio ? "studio-dark" : ""}`}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 max-sm:px-3 py-2 border-b border-line bg-surface shrink-0">
        <button type="button" onClick={onBack} className="btn btn-bare max-sm:w-[42px] max-sm:!px-0" title="Quay lại chọn phần cần xuất (Esc)">
          <ArrowLeft />
          <span className="max-sm:sr-only">Chọn lại khối</span>
        </button>
        <div className="w-px h-5 bg-line max-sm:hidden" />
        <h2 className="text-[15px] font-semibold truncate min-w-0">
          {p.name}
          {p.count && <span className="ml-1.5 text-[13px] font-normal tabular-nums text-ink-muted">{p.count}</span>}
        </h2>
        <button type="button" onClick={p.onClose} className="btn btn-bare btn-icon ml-auto lg:order-last lg:ml-0" aria-label="Đóng" title="Về mô hình 3D">
          <X />
        </button>
        {p.switcher && <div className="max-lg:w-full max-lg:[&_button]:flex-1">{p.switcher}</div>}
        <div className="flex gap-2 max-lg:w-full max-lg:[&>button]:flex-1 lg:ml-auto">
          <button type="button" onClick={() => setOpen(true)} className="btn btn-line lg:!hidden" aria-expanded={open}>
            <SlidersHorizontal />
            <span className="max-[400px]:hidden">Thiết lập</span>
            <span className="min-[401px]:hidden">Chỉnh</span>
          </button>
          {p.actions}
        </div>
      </header>

      <div className="flex-1 min-h-0 flex">
        <nav aria-label={p.itemsLabel} className="w-[236px] shrink-0 overflow-y-auto border-r border-line bg-surface p-2 max-lg:hidden">
          {items.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onPick(s.id)}
              aria-current={i === index}
              className={`w-full flex items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-tactile ${i === index ? "bg-accent-soft" : "hover:bg-surface-hover"}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-ink" title={s.title}>{s.title}</span>
                <span className="block truncate text-[13px] tabular-nums text-ink-muted">{s.sub}</span>
              </span>
              {s.warn && <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0 text-warning" aria-label="Có lưu ý" />}
            </button>
          ))}
        </nav>

        <main className="flex-1 min-w-0 flex flex-col">
          {items.length > 0 && (
            <div className="lg:hidden flex items-center gap-1.5 border-b border-line bg-surface px-3 py-1.5">
              <button type="button" className="btn btn-bare btn-icon" disabled={index === 0} onClick={() => go(index - 1)} aria-label="Mục trước">
                <ChevronLeft />
              </button>
              <select className="field min-w-0 flex-1" aria-label={p.itemsLabel} value={items[index].id} onChange={(e) => onPick(e.target.value)}>
                {items.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sub ? `${s.sub.split(" · ")[0]} · ` : ""}{s.title}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-bare btn-icon" disabled={index >= items.length - 1} onClick={() => go(index + 1)} aria-label="Mục sau">
                <ChevronRight />
              </button>
            </div>
          )}
          {p.notice && (
            <div role={p.notice.bad ? "alert" : "status"} className={`border-b px-4 py-2 text-[13px] text-ink [overflow-wrap:anywhere] ${p.notice.bad ? "border-danger bg-danger-soft" : "border-line bg-success-soft"}`}>
              {p.notice.text}
            </div>
          )}
          {p.warnings.length > 0 && (
            <div className="flex gap-2 border-b border-warning-border bg-warning-soft px-4 py-2 text-[13px] text-ink max-h-28 overflow-y-auto">
              <AlertTriangle className="mt-0.5 w-4 h-4 shrink-0 text-warning" />
              <span className="text-pretty [overflow-wrap:anywhere]">{p.warnings.join(" ")}</span>
            </div>
          )}
          <div className="relative flex-1 min-h-0 flex flex-col bg-canvas">
            {p.children}
            {work.state !== "ready" && (
              <div className={`absolute inset-0 grid place-items-center p-4 ${p.children ? "bg-scrim" : ""} ${work.state === "working" ? "appear-late" : ""}`}>
                <div className="w-full max-w-[380px] space-y-3 rounded-[14px] border border-line bg-surface p-5 shadow-modal" role={work.state === "error" ? "alert" : "status"}>
                  {work.state === "working" ? (
                    <>
                      <div className="text-[14.5px] font-semibold">{p.words.working}</div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuemin={0} aria-valuemax={work.total} aria-valuenow={work.done} aria-label="Tiến độ">
                        <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.max(4, (work.done / Math.max(1, work.total)) * 100)}%` }} />
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-[13px] tabular-nums text-ink-muted">
                          {work.name ? `${Math.min(work.done + 1, work.total)}/${work.total} · ${work.name}` : "Đang đọc mô hình"}
                        </span>
                        <button type="button" onClick={p.onStop} className="btn btn-line shrink-0">Dừng</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[14.5px] font-semibold">{work.state === "stopped" ? "Đã dừng" : p.words.failed}</div>
                      <p className="text-[13px] leading-relaxed text-ink-secondary">{work.state === "stopped" ? p.words.stopped : work.message}</p>
                      <div className="flex gap-2">
                        <button type="button" onClick={p.onRetry} className="btn btn-main">{p.words.retry}</button>
                        <button type="button" onClick={onBack} className="btn btn-line">Chọn lại khối</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Thiết lập: cột bên phải trên máy tính, tấm trượt trên màn hình nhỏ */}
        {open && <div className="lg:hidden fixed inset-0 z-10 bg-scrim" onClick={() => setOpen(false)} />}
        <aside
          aria-label={p.panelLabel}
          className={`w-[300px] shrink-0 overflow-y-auto border-l border-line bg-surface p-4 space-y-4 max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:w-[min(400px,92vw)] max-lg:shadow-modal ${open ? "" : "max-lg:hidden"}`}
        >
          <div className="lg:hidden flex items-center justify-between">
            <span className="text-[16px] font-semibold">{p.panelLabel}</span>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-bare btn-icon" aria-label="Đóng thiết lập">
              <X />
            </button>
          </div>
          {p.panel}
        </aside>
      </div>
    </div>
  );
}

// ---- Ô thiết lập ----

export const HEADING = "text-[13px] font-semibold text-ink";

export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="space-y-1.5" role="group" aria-label={label}>
      <div className={HEADING}>{label}</div>
      <div className="seg [&>button]:flex-1 [&>button]:!px-1">
        {options.map(([v, text]) => (
          <button key={text} type="button" aria-pressed={value === v} className={value === v ? "picked" : ""} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Check({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer max-lg:min-h-11">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-[var(--accent-primary)]" />
      <span className="text-[13px] leading-snug">
        <span className="block font-medium text-ink">{label}</span>
        <span className="block text-ink-muted">{hint}</span>
      </span>
    </label>
  );
}

/** Những thứ ít khi phải đổi, gập lại cho bảng thiết lập ngắn */
export function More({ children }: { children: ReactNode }) {
  return (
    <details className="group border-t border-line pt-2">
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-lg text-[13px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
        Tuỳ chọn thêm
        <ChevronRight className="w-4 h-4 text-ink-muted transition-transform group-open:rotate-90" />
      </summary>
      <div className="space-y-4 pt-2">{children}</div>
    </details>
  );
}

/** Các ô chữ của khung tên. Ô bỏ trống thì không in ra */
export function TitleForm({ title, onChange }: { title: TitleInfo; onChange: (patch: Partial<TitleInfo>) => void }) {
  const field = (key: "company" | "project" | "client" | "drawer" | "checker" | "date", label: string, placeholder = "") => (
    <label className="block space-y-1 min-w-0">
      <span className="block text-[13px] text-ink-secondary">{label}</span>
      <input className="field" value={title[key] ?? ""} placeholder={placeholder} maxLength={160} onChange={(e) => onChange({ [key]: e.target.value })} />
    </label>
  );
  return (
    <div className="border-t border-line pt-4 space-y-3">
      <div>
        <div className="text-[14.5px] font-semibold">Khung tên</div>
        <p className="text-[13px] text-ink-muted">Ô bỏ trống thì không in ra</p>
      </div>
      {field("company", "Tên xưởng", "Nhớ lại cho lần sau")}
      {field("project", "Công trình")}
      {field("client", "Khách hàng")}
      <div className="grid grid-cols-2 gap-2">
        {field("drawer", "Người vẽ")}
        {field("checker", "Người kiểm tra")}
      </div>
      {field("date", "Ngày")}
      <label className="block space-y-1">
        <span className="block text-[13px] text-ink-secondary">Ghi chú, mỗi dòng một ý</span>
        <textarea className="field py-2 min-h-16" maxLength={600} value={title.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </label>
    </div>
  );
}
