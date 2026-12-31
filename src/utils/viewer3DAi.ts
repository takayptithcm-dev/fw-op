import { DisplayUnit, SourceScale, ToolMode } from "./threeUnits";

export interface Viewer3DGroupContext {
  id: string;
  name: string;
  /** Tên layer trong file gốc */
  layer?: string;
  /** Các nhóm con nằm ngay bên trong, dùng id này để làm việc riêng với chúng */
  subGroups?: { id: string; name: string; meshCount: number }[];
  meshCount: number;
  wMm: number;
  hMm: number;
  dMm: number;
  minYMm: number;
  hidden: boolean;
  selected: boolean;
  hasSpec: boolean;
  specSummary?: string;
  /** Normalized 0..1 screen coordinates in current viewport if visible */
  screenX?: number;
  screenY?: number;
}

export interface Viewer3DNoteContext {
  id: string;
  name: string;
  strokeCount: number;
  visible: boolean;
}

export interface Viewer3DPresetContext {
  id: string;
  category: string;
  title: string;
  summary: string;
}

export interface Viewer3DSceneContext {
  hasModel: boolean;
  modelName: string;
  displayUnit: DisplayUnit;
  sourceScale: SourceScale;
  overallDimsText: string;
  overallMm?: { w: number; h: number; d: number };
  totalParts: number;
  totalGroups: number;
  hiddenMeshCount: number;
  selectedGroupIds: string[];
  selectedGroupNames: string[];
  selectedMeshCount: number;
  toolMode: ToolMode;
  selectByGroup: boolean;
  showGrid: boolean;
  showOverallBox: boolean;
  showSpecPins: boolean;
  darkStudio: boolean;
  measurementCount: number;
  taggedSpecCount: number;
  groups: Viewer3DGroupContext[];
  savedNotes: Viewer3DNoteContext[];
  specPresets: Viewer3DPresetContext[];
}

export interface Viewer3DFunctionCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface Viewer3DFunctionResult {
  type: "function_result";
  call_id: string;
  name: string;
  result: string;
}

export interface Viewer3DActionLog {
  id: string;
  toolName: string;
  label: string;
  ok: boolean;
  detail?: string;
}

export interface Viewer3DChatHistoryTurn {
  role: "user" | "model";
  text: string;
}

export interface Viewer3DAiRequestPayload {
  message: string;
  history: Viewer3DChatHistoryTurn[];
  sceneContext: Viewer3DSceneContext;
  viewportImageBase64?: string;
  continuation?: {
    originalMessage: string;
    assistantSteps: unknown[];
    functionResults: Viewer3DFunctionResult[];
  };
}

export interface Viewer3DAiResponsePayload {
  reply: string;
  functionCalls: Viewer3DFunctionCall[];
  assistantSteps: unknown[];
}

export async function callViewer3DAi(
  payload: Viewer3DAiRequestPayload
): Promise<Viewer3DAiResponsePayload> {
  const response = await fetch("/api/gemini/assistant-3d", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      typeof errorData.error === "string" && errorData.error
        ? errorData.error
        : "Không thể kết nối Trợ lý AI 3D. Vui lòng thử lại."
    );
  }

  return (await response.json()) as Viewer3DAiResponsePayload;
}
