/**
 * Phía trình duyệt của cổng MCP: nhận lệnh từ Agent qua SSE, chạy lần lượt trên mô hình 3D đang mở, gửi kết quả về.
 * Tắt mặc định; bật ở Công cụ > Kết nối AI (MCP).
 */
import { useSyncExternalStore } from "react";
import type { Viewer3DActionLog, Viewer3DFunctionCall, Viewer3DFunctionResult, Viewer3DSceneContext } from "./viewer3DAi";

export interface McpScene {
  getContext: () => Viewer3DSceneContext;
  capture: () => string | undefined;
  execute: (calls: Viewer3DFunctionCall[]) => Promise<{ results: Viewer3DFunctionResult[]; logs: Viewer3DActionLog[] }>;
  /** Đưa màn 3D này lên trước để người dùng thấy Agent đang làm gì */
  reveal: () => void;
  notify: (message: string) => void;
}

export type McpResult = { ok: boolean; [key: string]: unknown };

const NO_MODEL: McpResult = { ok: false, error: "FW.Op chưa mở file 3D nào. Hãy nhờ người dùng mở file 3D trong app rồi thử lại." };

export async function runMcpTool(scene: McpScene | undefined, tool: string, args: Record<string, unknown>, agent: string): Promise<McpResult> {
  const ctx = scene?.getContext();
  if (tool === "get_status")
    return { ok: true, appOpen: true, hasModel: Boolean(ctx?.hasModel), ...(ctx?.hasModel ? { modelName: ctx.modelName, totalGroups: ctx.totalGroups, taggedGroups: ctx.groups.filter((g) => g.hasSpec).length } : {}) };
  if (!scene || !ctx?.hasModel) return NO_MODEL;

  if (tool === "list_spec_presets") return { ok: true, presets: ctx.specPresets };
  if (tool === "get_screenshot") {
    const image = scene.capture();
    return image ? { ok: true, image } : { ok: false, error: "Không chụp được khung nhìn 3D." };
  }
  if (tool === "get_model") {
    const q = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
    const groups = ctx.groups
      .filter((g) => (!q || g.name.toLowerCase().includes(q)) && (args.onlyWithoutSpec !== true || !g.hasSpec))
      .map((g) => ({ groupId: g.id, name: g.name, ...(g.layer ? { layer: g.layer } : {}), ...(g.subGroups ? { subGroups: g.subGroups.map((c) => ({ groupId: c.id, name: c.name, parts: c.meshCount })) } : {}), wMm: g.wMm, hMm: g.hMm, dMm: g.dMm, parts: g.meshCount, hidden: g.hidden, selected: g.selected, spec: g.specSummary ?? null }));
    return { ok: true, modelName: ctx.modelName, overallMm: ctx.overallMm, totalGroups: ctx.totalGroups, returned: groups.length, groups, savedNotes: ctx.savedNotes };
  }

  scene.reveal();
  const { results, logs } = await scene.execute([{ id: "mcp", name: tool, arguments: args }]);
  const label = logs.map((l) => l.label).join(" · ");
  if (label) scene.notify(`${agent}: ${label}`);
  let detail: Record<string, unknown> = {};
  try {
    detail = JSON.parse(results[0]?.result || "{}") as Record<string, unknown>;
  } catch {
    // giữ rỗng
  }
  return { ...detail, ok: logs.length > 0 && logs.every((l) => l.ok), message: label || "Lệnh không trả kết quả." };
}

/* ------------------------------- Màn 3D đang mở ------------------------------- */

const scenes = new Map<string, McpScene>();
export function registerMcpScene(key: string, scene: McpScene): () => void {
  scenes.set(key, scene);
  return () => void scenes.delete(key);
}
/** Màn 3D dùng gần nhất đứng cuối, Agent sẽ điều khiển màn đó */
export function touchMcpScene(key: string): void {
  const scene = scenes.get(key);
  if (!scene) return;
  scenes.delete(key);
  scenes.set(key, scene);
}
const currentScene = () => [...scenes.values()].pop();

/* ------------------------------- Kết nối ------------------------------- */

export interface McpLinkState {
  enabled: boolean;
  online: boolean;
  lastAgent: string;
  lastAt: number;
}
const STORE_KEY = "fwop_mcp_enabled";
let state: McpLinkState = { enabled: false, online: false, lastAgent: "", lastAt: 0 };
const listeners = new Set<() => void>();
const setState = (patch: Partial<McpLinkState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const useMcpLink = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, () => state);

const windowId = `w-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);

let source: EventSource | null = null;
let queue: Promise<unknown> = Promise.resolve();

const onFocus = () => void post("/api/mcp/focus", { id: windowId });

export function setMcpEnabled(on: boolean): void {
  try {
    localStorage.setItem(STORE_KEY, on ? "1" : "0");
  } catch {
    // Không lưu được thì chỉ có tác dụng trong lần mở này
  }
  if (!on) {
    source?.close();
    source = null;
    window.removeEventListener("focus", onFocus);
    setState({ enabled: false, online: false });
    return;
  }
  if (source) return;
  setState({ enabled: true });
  source = new EventSource(`/api/mcp/events?id=${windowId}`);
  source.onopen = () => setState({ online: true });
  source.onerror = () => setState({ online: false });
  source.onmessage = (e) => {
    const { callId, tool, args, agent } = JSON.parse(e.data as string) as { callId: string; tool: string; args: Record<string, unknown>; agent: string };
    setState({ lastAgent: agent, lastAt: Date.now() });
    // Chạy lần lượt, và chờ màn hình cập nhật xong để lệnh sau đọc được kết quả của lệnh trước
    queue = queue.then(async () => {
      const result = await runMcpTool(currentScene(), tool, args, agent).catch((err: unknown) => ({
        ok: false,
        error: err instanceof Error ? err.message : "Lỗi khi chạy lệnh.",
      }));
      await new Promise((r) => setTimeout(r, 60));
      await post("/api/mcp/result", { callId, result });
    });
  };
  window.addEventListener("focus", onFocus);
}

export function startMcpIfEnabled(): void {
  try {
    if (localStorage.getItem(STORE_KEY) === "1") setMcpEnabled(true);
  } catch {
    // Trình duyệt chặn lưu trữ: để tắt
  }
}
