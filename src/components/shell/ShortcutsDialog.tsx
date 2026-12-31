import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useDialogFocus } from "../../hooks/useDialogFocus";

const GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: "Chung",
    items: [
      ["Ctrl + O", "Mở file 3D"],
      ["Ctrl + S", "Lưu dự án (.json)"],
      ["?", "Bảng phím tắt"],
      ["Esc", "Đóng menu / hộp thoại"],
    ],
  },
  {
    title: "Không gian 3D",
    items: [
      ["Chuột trái", "Xoay"],
      ["Chuột phải", "Dời hình; bấm vào khối để mở menu"],
      ["Lăn chuột", "Phóng vào chỗ con trỏ"],
      ["Bấm đúp", "Tới gần khối; với nhóm thì mở vào bên trong"],
      ["V", "Chọn khối"],
      ["Q", "Quét chọn nhiều khối"],
      ["R", "Đo 2 điểm"],
      ["M", "Ghi chú"],
      ["I", "Chỉ hiện khối đang chọn / quay lại"],
      ["Ctrl + G", "Gộp nhóm (Group)"],
      ["Ctrl + Shift + G", "Tách nhóm (Ungroup)"],
      ["Ctrl + Z / Ctrl + Y", "Hoàn tác / làm lại gộp, tách, ẩn hiện"],
      ["F", "Tới gần khối đang chọn"],
      ["0", "Vừa khung"],
      ["H", "Ẩn / hiện bảng"],
      ["Shift", "Giữ để chọn thêm khối"],
      ["Esc", "Bỏ chọn, ra khỏi nhóm đang mở, về công cụ Xoay"],
    ],
  },
];

/** `only3D`: mở từ màn hình 3D thì phím của mô hình đứng trước */
export default function ShortcutsDialog({ open, onClose, only3D = false }: { open: boolean; onClose: () => void; only3D?: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  useDialogFocus(boxRef, open);
  useEffect(() => {
    if (!open) return;
    // Bắt ở pha capture và chặn lan truyền: Esc chỉ đóng hộp thoại, không đóng luôn studio phía sau
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  const groups = only3D ? [GROUPS[1], GROUPS[0]] : GROUPS;
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-scrim p-4" onClick={onClose}>
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[660px] max-h-[85vh] overflow-hidden rounded-[14px] border border-line bg-surface shadow-modal flex flex-col"
      >
        <div className="shrink-0 flex items-center gap-2 pl-6 pr-4 py-3.5 border-b border-line">
          <h2 id="shortcuts-title" className="text-[18px] font-semibold text-ink flex-1">Phím tắt</h2>
          <button type="button" onClick={onClose} className="btn btn-bare btn-icon" aria-label="Đóng">
            <X />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5 grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-8">
          {groups.map((g) => (
            <section key={g.title}>
              <h3 className="text-[14.5px] font-semibold text-ink mb-3">{g.title}</h3>
              <dl className="space-y-1">
                {g.items.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 text-[13.5px] min-h-7">
                    <dt className="text-ink-secondary">{v}</dt>
                    <dd className="shrink-0">
                      <kbd className="whitespace-nowrap font-sans font-medium text-xs px-2 py-0.5 rounded-md border border-line-strong bg-surface-subtle text-ink">{k}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
