import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';

/** Hộp thoại đang mở: Tab chỉ đi trong hộp, đóng lại thì con trỏ bàn phím về đúng nút đã mở nó. */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean) {
  // Ghi lại ngay lúc vẽ lần mở đầu tiên: chờ tới effect thì ô có autoFocus trong hộp đã giành con trỏ mất rồi
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = document.activeElement;
  wasOpen.current = open;

  useEffect(() => {
    if (!open) return;
    const before = opener.current instanceof HTMLElement ? opener.current : null;
    const box = ref.current;
    if (box && !box.contains(document.activeElement)) {
      box.tabIndex = -1;
      box.style.outline = "none";
      box.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      if (e.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
      if (items.length === 0) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : -1) : at === -1 || at === items.length - 1 ? 0 : -1;
      if (next === -1) return;
      e.preventDefault();
      items[next].focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [ref, open]);
}
