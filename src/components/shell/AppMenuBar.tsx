import React, { useEffect, useRef, useState } from "react";
import { Box, Check, ChevronDown, Home, Menu, Moon, Sun, X } from "lucide-react";
import { COMPACT_SCREEN, useMediaQuery } from "../../hooks/useMediaQuery";

export type MenuItem =
  | {
      type?: "item";
      label: string;
      shortcut?: string;
      onSelect?: () => void;
      disabled?: boolean;
      checked?: boolean;
      icon?: React.ReactNode;
      danger?: boolean;
    }
  | { type: "separator" }
  | { type: "label"; label: string };

export interface MenuDef {
  id: string;
  label: string;
  items: MenuItem[];
}

export interface DocTab {
  id: string;
  label: string;
  kind?: "home" | "3d" | "bom";
  active?: boolean;
  dirty?: boolean;
  onSelect?: () => void;
  onClose?: () => void;
}

interface AppMenuBarProps {
  menus: MenuDef[];
  tabs?: DocTab[];
  darkStudio: boolean;
  onToggleTheme: () => void;
  onLogoClick?: () => void;
  /** Nội dung bên phải (trước nút theme) */
  right?: React.ReactNode;
  className?: string;
}

function BrandMark() {
  return (
    <img
      src="/fw-logo.png"
      alt="FW"
      draggable={false}
      className="w-[22px] h-[22px] object-contain shrink-0"
    />
  );
}

export default function AppMenuBar({
  menus,
  tabs,
  darkStudio,
  onToggleTheme,
  onLogoClick,
  right,
  className = "",
}: AppMenuBarProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [focusIdx, setFocusIdx] = useState(-1);
  const barRef = useRef<HTMLDivElement>(null);
  // Màn hình hẹp không đủ chỗ dàn 5-6 menu cạnh nhau: gom vào một nút, bấm từng mục để xổ ra.
  const compact = useMediaQuery(COMPACT_SCREEN);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Mở nhiều file thì thanh tab cuộn ngang: luôn đưa tab đang xem vào khung nhìn.
  const activeTabRef = useRef<HTMLDivElement>(null);
  const activeTabId = tabs?.find((t) => t.active)?.id;
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTabId, tabs?.length, compact]);
  const closeMenus = () => {
    setOpenId(null);
    setDrawerOpen(false);
  };

  useEffect(() => {
    if (!openId && !drawerOpen) return;
    const onDown = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) closeMenus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMenus();
        return;
      }
      const menu = menus.find((m) => m.id === openId);
      if (!menu) return;
      const actionable = menu.items
        .map((it, i) => ({ it, i }))
        .filter(({ it }) => (it.type ?? "item") === "item" && !(it as { disabled?: boolean }).disabled);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!actionable.length) return;
        const pos = actionable.findIndex((a) => a.i === focusIdx);
        const next =
          e.key === "ArrowDown"
            ? actionable[(pos + 1) % actionable.length]
            : actionable[(pos - 1 + actionable.length) % actionable.length];
        setFocusIdx(next.i);
      } else if (!compact && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        e.preventDefault();
        const idx = menus.findIndex((m) => m.id === openId);
        const next = menus[(idx + (e.key === "ArrowRight" ? 1 : -1) + menus.length) % menus.length];
        setOpenId(next.id);
        setFocusIdx(-1);
      } else if (e.key === "Enter" && focusIdx >= 0) {
        e.preventDefault();
        const it = menu.items[focusIdx] as { onSelect?: () => void };
        closeMenus();
        it?.onSelect?.();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [openId, drawerOpen, compact, focusIdx, menus]);

  const renderItems = (menu: MenuDef) =>
    menu.items.map((it, i) => {
      if (it.type === "separator") {
        return <div key={i} role="separator" className="my-1.5 h-px bg-line" />;
      }
      if (it.type === "label") {
        return (
          <div key={i} className="px-2.5 pt-2 pb-1 text-xs font-semibold text-ink-muted">
            {it.label}
          </div>
        );
      }
      const focused = focusIdx === i;
      return (
        <button
          key={i}
          type="button"
          role={it.checked !== undefined ? "menuitemcheckbox" : "menuitem"}
          aria-checked={it.checked}
          disabled={it.disabled}
          onPointerEnter={() => setFocusIdx(i)}
          onClick={() => {
            closeMenus();
            it.onSelect?.();
          }}
          className={`w-full flex items-center gap-2 pl-2 pr-3 rounded-md ${compact ? "h-11" : "h-8"} text-left text-[13.5px] transition-colors ${
            it.disabled
              ? "text-ink-muted/50 cursor-default"
              : focused
              ? "bg-accent-soft text-ink"
              : it.danger
              ? "text-danger"
              : "text-ink"
          }`}
        >
          <span className="w-4 h-4 flex items-center justify-center shrink-0">
            {it.checked ? <Check className="w-3.5 h-3.5" /> : it.icon}
          </span>
          <span className="flex-1 truncate">{it.label}</span>
          {it.shortcut && (
            <span className="ml-6 text-xs text-ink-muted">
              {it.shortcut}
            </span>
          )}
        </button>
      );
    });

  return (
    <div
      ref={barRef}
      role="menubar"
      aria-label="Thanh menu ứng dụng"
      className={`relative z-[70] h-10 shrink-0 flex items-stretch bg-bar text-bar-ink text-[13.5px] select-none no-print ${className}`}
    >
      <button
        type="button"
        onClick={onLogoClick}
        className="flex items-center gap-2 pl-4 pr-3 shrink-0 hover:bg-bar-hover transition-tactile"
        title="Trang chủ"
        aria-label="Về trang chủ"
      >
        <BrandMark />
        <span className="font-semibold tracking-tight hidden sm:inline">FW.Op</span>
      </button>

      {compact && (
        <div className="relative flex items-stretch shrink-0">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={drawerOpen}
            onClick={() => {
              setDrawerOpen(!drawerOpen);
              setOpenId(null);
              setFocusIdx(-1);
            }}
            className={`flex items-center gap-1.5 px-2.5 whitespace-nowrap transition-colors ${
              drawerOpen ? "bg-bar-hover text-bar-ink" : "text-bar-ink hover:bg-bar-hover"
            }`}
          >
            <Menu className="w-4 h-4" />
            Menu
          </button>
          {drawerOpen && (
            <div
              role="menu"
              aria-label="Tất cả menu"
              className="absolute left-0 top-full mt-1 w-[min(300px,calc(100vw-56px))] max-h-[70vh] overflow-y-auto p-1.5 rounded-[10px] bg-surface text-ink border border-line shadow-modal"
            >
              {menus.map((menu) => (
                <div key={menu.id}>
                  <button
                    type="button"
                    aria-expanded={openId === menu.id}
                    onClick={() => {
                      setOpenId(openId === menu.id ? null : menu.id);
                      setFocusIdx(-1);
                    }}
                    className="w-full flex items-center justify-between px-3 h-11 rounded-md text-left font-semibold text-ink hover:bg-surface-subtle"
                  >
                    {menu.label}
                    <ChevronDown
                      className={`w-4 h-4 text-ink-muted transition-transform ${openId === menu.id ? "rotate-180" : ""}`}
                    />
                  </button>
                  {openId === menu.id && <div className="py-1">{renderItems(menu)}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!compact && (
      <div className="flex items-stretch shrink-0">
        {menus.map((menu) => {
          const isOpen = openId === menu.id;
          return (
            <div key={menu.id} className="relative flex items-stretch">
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpenId(isOpen ? null : menu.id);
                  setFocusIdx(-1);
                }}
                onPointerEnter={() => {
                  if (openId && openId !== menu.id) {
                    setOpenId(menu.id);
                    setFocusIdx(-1);
                  }
                }}
                className={`px-3 whitespace-nowrap transition-colors ${
                  isOpen ? "bg-bar-hover text-bar-ink" : "text-bar-ink-muted hover:bg-bar-hover hover:text-bar-ink"
                }`}
              >
                {menu.label}
              </button>
              {isOpen && (
                <div
                  role="menu"
                  aria-label={menu.label}
                  className="absolute left-0 top-full mt-1 min-w-[264px] p-1.5 rounded-[10px] bg-surface text-ink border border-line shadow-modal"
                >
                  {renderItems(menu)}
                </div>
              )}
            </div>
          );
        })}
      </div>
      )}

      {tabs && tabs.length > 0 && (
        <div className="flex items-end min-w-0 ml-1 lg:ml-4 gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Tài liệu đang mở">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              role="tab"
              aria-selected={tab.active}
              className={`group relative ${tab.kind === "home" ? "hidden sm:flex" : "flex"} h-[34px] items-center gap-2 pl-3.5 pr-1.5 shrink-0 lg:shrink min-w-[120px] max-w-[180px] lg:max-w-[260px] rounded-t-[8px] cursor-pointer transition-colors ${
                tab.active ? "bg-surface text-ink" : "text-bar-ink-muted hover:text-bar-ink hover:bg-bar-hover"
              }`}
              onClick={tab.onSelect}
              ref={tab.active ? activeTabRef : undefined}
              title={tab.label}
            >
              {tab.kind === "home" ? <Home className="w-3.5 h-3.5 shrink-0 opacity-75" /> : <Box className="w-3.5 h-3.5 shrink-0 opacity-75" />}
              <span className={`truncate text-[13px] ${tab.active ? "font-semibold" : ""}`}>{tab.label}</span>
              {tab.dirty && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" aria-label="Chưa lưu" />}
              {tab.onClose ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    tab.onClose?.();
                  }}
                  className={`${compact ? "w-9 h-[34px]" : "w-6 h-6"} shrink-0 rounded-md flex items-center justify-center opacity-65 group-hover:opacity-100 hover:bg-current/12`}
                  aria-label={`Đóng ${tab.label}`}
                  title="Đóng"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="w-1" />
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex-1" />

      <div className="flex items-center gap-0.5 pr-2 shrink-0">
        {right}
        <button
          type="button"
          onClick={onToggleTheme}
          className="w-9 h-8 max-lg:w-10 max-lg:h-10 rounded-[7px] flex items-center justify-center text-bar-ink-muted hover:text-bar-ink hover:bg-bar-hover transition-tactile"
          title={darkStudio ? "Giao diện sáng" : "Giao diện tối"}
          aria-label={darkStudio ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
        >
          {darkStudio ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}
