export type Viewer3dAction =
  | "escape" | "help" | "open3d" | "panel" | "fit"
  | "note" | "inspect" | "marquee" | "measure"
  | "isolate" | "focus" | "undo" | "redo" | "group" | "ungroup";

interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const PLAIN: Record<string, Viewer3dAction> = { v: "inspect", q: "marquee", r: "measure", "0": "fit", h: "panel", m: "note", i: "isolate", f: "focus", "?": "help" };

/** Phím bấm trong màn hình 3D ứng với việc gì. Trả null khi phím đó không dành cho mô hình. */
export function viewer3dKey(e: KeyInput, s: { typing: boolean; dialogOpen: boolean; noteMode: boolean }): Viewer3dAction | null {
  if (e.key === "Escape") return s.typing && !s.dialogOpen ? null : "escape";
  if (s.typing || s.dialogOpen) return null;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (key === "o") return "open3d";
    // Đang ghi chú thì Ctrl+Z là của nét vẽ
    if (s.noteMode) return null;
    if (key === "g") return e.shiftKey ? "ungroup" : "group";
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    return key === "y" && !e.shiftKey ? "redo" : null;
  }
  if (e.altKey) return null;
  const action = PLAIN[key] ?? null;
  return s.noteMode && action !== "note" && action !== "help" ? null : action;
}
