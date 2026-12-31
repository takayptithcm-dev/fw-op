import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

export type ViewportMenuItem =
  | { label: string; shortcut?: string; icon?: React.ReactNode; checked?: boolean; hint?: string; onSelect: () => void }
  | { heading: string }
  | "line";

/** Menu nổi trong khung 3D: menu chuột phải trên khối, và menu góc nhìn / kiểu hiển thị. Tự lùi vào khi sát mép. */
export function ViewportMenu({ x, y, label, title, items, onClose }: { x: number; y: number; label: string; title?: string; items: ViewportMenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current!;
    const box = el.offsetParent?.getBoundingClientRect() ?? { width: innerWidth, height: innerHeight };
    setAt({
      left: Math.max(8, Math.min(x, box.width - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(y, box.height - el.offsetHeight - 8)),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      const buttons = [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape" || e.key === "Tab") onClose();
      else if (e.key === "ArrowDown") buttons[(i + 1) % buttons.length]?.focus();
      else if (e.key === "ArrowUp") buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
      else if (e.key !== "Enter" && e.key !== " ") return;
      e.stopPropagation();
      if (e.key !== "Enter" && e.key !== " ") e.preventDefault();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      style={at}
      onContextMenu={(e) => e.preventDefault()}
      className="pointer-events-auto absolute z-50 w-[258px] max-h-[calc(100%-16px)] overflow-y-auto rounded-[10px] border border-line bg-surface p-1.5 text-ink shadow-modal"
    >
      {title && <div className="px-2.5 pt-1 pb-1.5 text-[13.5px] font-semibold truncate" title={title}>{title}</div>}
      {items.map((it, i) =>
        it === "line" ? (
          <div key={i} role="separator" className="my-1.5 h-px bg-line" />
        ) : "heading" in it ? (
          <div key={i} className="px-2.5 pt-1.5 pb-1 text-xs font-semibold text-ink-muted">{it.heading}</div>
        ) : (
          <button
            key={i}
            type="button"
            role={it.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={it.checked}
            title={it.hint}
            onClick={() => {
              onClose();
              it.onSelect();
            }}
            className="w-full flex items-center gap-2 pl-2 pr-3 h-8 max-lg:h-11 rounded-md text-left text-[13.5px] hover:bg-surface-hover focus-visible:bg-surface-hover outline-none transition-colors"
          >
            <span className="w-4 h-4 flex items-center justify-center shrink-0 text-ink-muted [&>svg]:w-4 [&>svg]:h-4">{it.checked ? <Check className="text-accent" /> : it.icon}</span>
            <span className="flex-1 truncate">{it.label}</span>
            {it.shortcut && <span className="text-xs text-ink-muted max-lg:hidden">{it.shortcut}</span>}
          </button>
        )
      )}
    </div>
  );
}
