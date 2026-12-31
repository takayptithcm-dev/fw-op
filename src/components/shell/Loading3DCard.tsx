import React, { useEffect, useState } from "react";
import { FwLogoLoader } from "./FwLogoLoader";

/** Thẻ chờ khi mở file 3D: nói rõ file nào, nặng bao nhiêu và đã chạy bao lâu để người dùng biết app không treo. */
export function Loading3DCard({ name, bytes = 0, inViewport = false }: { name?: string; bytes?: number; inViewport?: boolean }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = window.setInterval(() => setSec(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  const mb = Math.round(bytes / 1048576);
  return (
    <div
      className={
        inViewport
          ? "pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4"
          : "fixed inset-0 z-[95] flex items-center justify-center p-4 bg-scrim"
      }
    >
      <div role="status" className="w-full max-w-[380px] rounded-[12px] border border-line bg-surface px-5 py-4 shadow-modal flex items-center gap-3">
        <FwLogoLoader size="md" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink">Đang mở file 3D</p>
          {name && (
            <p className="mt-0.5 flex gap-1.5 text-[13.5px] text-ink-secondary">
              <span className="truncate">{name}</span>
              {mb > 0 && <span className="shrink-0 tabular-nums">{mb} MB</span>}
            </p>
          )}
          <p className="mt-1 text-xs text-ink-muted" aria-hidden="true">
            {mb >= 60 ? "File nặng, có thể mất 1–2 phút" : "Đang đọc hình khối và kích thước"}
            {sec >= 3 && <span className="tabular-nums"> · {sec} giây</span>}
          </p>
        </div>
      </div>
    </div>
  );
}
