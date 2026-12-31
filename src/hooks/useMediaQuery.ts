import { useSyncExternalStore } from "react";

/** Theo dõi một điều kiện kích thước màn hình, tự cập nhật khi xoay máy hoặc đổi cỡ cửa sổ. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}

/** Dưới mức này không đủ chỗ cho menu dàn ngang và bảng thuộc tính đứng cạnh hình. */
export const COMPACT_SCREEN = "(max-width: 1023px)";
