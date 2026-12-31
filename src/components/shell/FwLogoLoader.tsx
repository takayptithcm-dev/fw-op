import React from "react";

interface FwLogoLoaderProps {
  /** Kích thước logo */
  size?: "xs" | "sm" | "md" | "lg";
  /** Nhãn hiển thị kèm (tùy chọn) */
  label?: string;
  /** Hiển thị dạng dọc (icon trên, chữ dưới) thay vì ngang */
  vertical?: boolean;
  className?: string;
}

const SIZE_CLS: Record<NonNullable<FwLogoLoaderProps["size"]>, string> = {
  xs: "w-4 h-4",
  sm: "w-6 h-6",
  md: "w-10 h-10",
  lg: "w-14 h-14",
};

/**
 * Hiển thị logo FW với hiệu ứng loading nhẹ nhàng (thở & nâng nhẹ).
 */
export function FwLogoLoader({
  size = "md",
  label,
  vertical = false,
  className = "",
}: FwLogoLoaderProps) {
  return (
    <span
      className={`inline-flex items-center justify-center ${
        vertical ? "flex-col gap-2.5 text-center" : "gap-2.5"
      } ${className}`}
    >
      <span className="relative inline-flex items-center justify-center shrink-0">
        <span
          aria-hidden="true"
          className="fw-logo-halo absolute inset-[-4px] rounded-full"
        />
        <img
          src="/fw-logo.png"
          alt="FW"
          draggable={false}
          className={`${SIZE_CLS[size]} object-contain fw-logo-loading relative`}
        />
      </span>
      {label && <span className="text-sm font-medium text-ink">{label}</span>}
    </span>
  );
}
