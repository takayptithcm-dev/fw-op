import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Vùng cuộn của bảng bên cạnh. Còn nội dung phía dưới thì mép dưới mờ dần, có mũi tên, để không ai tưởng bảng đã hết */
export function PanelScroll({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!box.current || !end.current) return;
    const watch = new IntersectionObserver(([e]) => setMore(!e.isIntersecting), { root: box.current, rootMargin: "0px 0px 8px 0px" });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, []);

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div ref={box} data-panel-scroll className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-pb-10">
        <div className="divide-y divide-line">{children}</div>
        <div ref={end} className="h-px" />
      </div>
      <div
        aria-hidden="true"
        data-more={more}
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-10 flex items-end justify-center pb-1 bg-linear-to-t from-surface via-surface/85 to-transparent text-ink-secondary transition-opacity duration-150 ${more ? "opacity-100" : "opacity-0"}`}
      >
        <ChevronDown className="w-4 h-4" />
      </div>
    </div>
  );
}
