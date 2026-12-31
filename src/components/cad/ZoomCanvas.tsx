import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { sheetToSvg } from "../../utils/cad/svg";
import type { DimHead, Sheet } from "../../utils/cad/sheet";

const PAD = 16;
/** Chỗ cho thanh phóng to ở góc dưới, để nó không che số bản vẽ hay tấm cắt */
const BAR = 60;

interface Props {
  /** Mã SVG do app tự tạo, có viewBox đúng bằng w x h */
  svg: string;
  w: number;
  h: number;
  label: string;
  /** Đổi giá trị này thì về lại mức vừa khung */
  resetKey: string;
  maxZoom?: number;
  /** Phóng tới vùng này, toạ độ theo viewBox, gốc ở góc trên bên trái. Đối tượng mới = phóng lại */
  focus?: { x: number; y: number; w: number; h: number } | null;
  className?: string;
}

/** Hình vector phóng to, thu nhỏ và kéo được. Mức 1 = vừa khung */
export function ZoomCanvas({ svg, w, h, label, resetKey, maxZoom = 16, focus = null, className = "" }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const pan = useRef(() => {});
  /** Điểm trên hình phải nằm đúng chỗ này trong khung sau khi đổi mức phóng */
  const anchor = useRef<{ rx: number; ry: number; x: number; y: number } | null>(null);

  const place = () => {
    const [a, box, paper] = [anchor.current, viewport.current, page.current];
    anchor.current = null;
    if (!a || !box || !paper) return;
    box.scrollLeft = paper.offsetLeft + a.rx * paper.offsetWidth - a.x;
    box.scrollTop = paper.offsetTop + a.ry * paper.offsetHeight - a.y;
  };
  const apply = (next: number, at: NonNullable<typeof anchor.current>) => {
    const z = Math.min(maxZoom, Math.max(1, next));
    anchor.current = at;
    // Cùng mức phóng thì không có lần vẽ lại nào để dời hình, phải dời ngay
    if (z === zoomRef.current) return place();
    zoomRef.current = z;
    setZoom(z);
  };
  const zoomTo = (next: number, clientX?: number, clientY?: number) => {
    const box = viewport.current?.getBoundingClientRect();
    const paper = page.current?.getBoundingClientRect();
    if (!box || !paper) return;
    const cx = clientX ?? box.left + box.width / 2;
    const cy = clientY ?? box.top + box.height / 2;
    apply(next, { rx: (cx - paper.left) / paper.width, ry: (cy - paper.top) / paper.height, x: cx - box.left, y: cy - box.top });
  };
  const zoomToRef = useRef(zoomTo);
  zoomToRef.current = zoomTo;

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => setRoom({ w: el.offsetWidth, h: el.offsetHeight });
    const watch = new ResizeObserver(measure);
    measure();
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useLayoutEffect(() => {
    zoomRef.current = 1;
    setZoom(1);
  }, [resetKey]);

  const fit = Math.max(1e-4, Math.min((room.w - PAD * 2) / w, (room.h - PAD - BAR) / h));

  useLayoutEffect(place, [zoom]);

  const fitRef = useRef(fit);
  fitRef.current = fit;
  const measured = room.w > 0;
  useLayoutEffect(() => {
    if (!focus || !measured) return;
    const box = viewport.current!;
    const z = Math.min((box.offsetWidth * 0.8) / focus.w, (box.offsetHeight * 0.8) / focus.h) / fitRef.current;
    apply(z, { rx: (focus.x + focus.w / 2) / w, ry: (focus.y + focus.h / 2) / h, x: box.offsetWidth / 2, y: box.offsetHeight / 2 });
    // Chỉ phóng tới khi người dùng chọn vùng mới, không phải mỗi lần đổi cỡ cửa sổ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, measured]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomToRef.current(zoomRef.current * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX, e.clientY);
    };
    // Chụm hai ngón
    let start: { dist: number; zoom: number } | null = null;
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onTouchStart = (e: TouchEvent) => {
      start = e.touches.length === 2 ? { dist: spread(e.touches), zoom: zoomRef.current } : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const [p, q] = [e.touches[0], e.touches[1]];
      zoomToRef.current((start.zoom * spread(e.touches)) / start.dist, (p.clientX + q.clientX) / 2, (p.clientY + q.clientY) / 2);
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.ctrlKey || e.metaKey || e.altKey || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "+" || e.key === "=") zoomToRef.current(zoomRef.current * 1.4);
      else if (e.key === "-") zoomToRef.current(zoomRef.current / 1.4);
      else if (e.key === "0") zoomToRef.current(1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      pan.current();
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    const el = viewport.current;
    // Cảm ứng thì để trình duyệt tự cuộn
    if (!el || e.pointerType === "touch" || e.button > 1) return;
    e.preventDefault();
    const from = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    const move = (m: PointerEvent) => {
      el.scrollLeft = from.left - (m.clientX - from.x);
      el.scrollTop = from.top - (m.clientY - from.y);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    pan.current = up;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div className="relative flex-1 min-h-0 min-w-0">
      <div
        ref={viewport}
        onPointerDown={onPointerDown}
        className={`absolute inset-0 bg-canvas ${zoom > 1 ? "overflow-auto cursor-grab active:cursor-grabbing" : "overflow-hidden"}`}
        style={{ touchAction: "pan-x pan-y" }}
      >
        <div className="grid place-items-center min-w-full min-h-full w-max" style={{ padding: PAD, paddingBottom: BAR }}>
          <div
            ref={page}
            role="img"
            aria-label={label}
            className={`bg-white shadow-float [&>svg]:block [&>svg]:w-full [&>svg]:h-full ${className}`}
            style={{ width: w * fit * zoom, height: h * fit * zoom }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>
      </div>
      <div className="absolute bottom-3 right-3 flex items-center rounded-[9px] border border-line bg-surface p-[3px] shadow-float">
        <button type="button" onClick={() => zoomTo(zoom / 1.4)} disabled={zoom <= 1} className="btn btn-sm btn-bare btn-icon" aria-label="Thu nhỏ" title="Thu nhỏ (phím -)">
          <ZoomOut />
        </button>
        <span className="min-w-11 text-center text-[13px] font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => zoomTo(zoom * 1.4)} disabled={zoom >= maxZoom} className="btn btn-sm btn-bare btn-icon" aria-label="Phóng to" title="Phóng to (phím +)">
          <ZoomIn />
        </button>
        <button type="button" onClick={() => zoomTo(1)} disabled={zoom === 1} className="btn btn-sm btn-bare btn-icon" aria-label="Vừa khung" title="Vừa khung (phím 0)">
          <Maximize />
        </button>
      </div>
    </div>
  );
}

/** Một tờ bản vẽ, đúng như khi in */
export function SheetCanvas({ sheet, head }: { sheet: Sheet; head: DimHead }) {
  const svg = useMemo(() => sheetToSvg(sheet, head), [sheet, head]);
  return (
    <ZoomCanvas
      svg={svg}
      w={sheet.w}
      h={sheet.h}
      label={`Bản vẽ ${sheet.number}: ${sheet.title}`}
      // Sang tờ khác thì về vừa khung; dàn lại đúng tờ đó thì giữ chỗ đang xem
      resetKey={`${sheet.id}|${sheet.paper}`}
    />
  );
}
