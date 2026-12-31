import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  Viewer3DActionLog,
  Viewer3DChatHistoryTurn,
  Viewer3DFunctionCall,
  Viewer3DFunctionResult,
  Viewer3DSceneContext,
  callViewer3DAi,
} from "../utils/viewer3DAi";

export interface Viewer3DAiMessage {
  id: string;
  role: "user" | "model";
  text: string;
  actions?: Viewer3DActionLog[];
  isError?: boolean;
}

interface Viewer3DAiChatProps {
  isOpen: boolean;
  onClose: () => void;
  darkStudio: boolean;
  hasModel: boolean;
  modelName: string;
  groupCount: number;
  getSceneContext: () => Viewer3DSceneContext;
  captureViewportForAi: () => string | undefined;
  executeFunctionCalls: (
    calls: Viewer3DFunctionCall[]
  ) => Promise<{
    results: Viewer3DFunctionResult[];
    logs: Viewer3DActionLog[];
  }>;
}

const QUICK_PROMPTS = [
  "Tự động phân tích và gắn quy cách sản xuất cho các khối chưa có quy cách",
  "Đặt lại tên tiếng Việt chuẩn cho các khối 3D theo hạng mục booth",
  "Tạo ghi chú 3D về kích thước & vật liệu cho các hạng mục chính ở góc nhìn này",
  "Cô lập khối lớn nhất và xoay góc trực diện",
  "Mở xem trước BVKT cho toàn bộ gian hàng và các khối đã gắn quy cách",
  "Thống kê kích thước và ước tính diện tích ván MDF/Formex cần dùng",
];

const INITIAL_GREETING: Viewer3DAiMessage = {
  id: "welcome",
  role: "model",
  text: "Xin chào! Tôi là **Trợ lý AI 3D**. Bạn cứ yêu cầu bằng tiếng Việt tự nhiên — tôi có thể tự động **gắn quy cách sản xuất, đổi tên khối, xoay/cô lập/ẩn hiện khối, đo khoảng cách, tạo ghi chú 3D, chụp ảnh 2.5K, mở Xem trước BVKT hoặc bản vẽ AutoCAD, xuất BOM** ngay trên mô hình 3D này.",
};

export const Viewer3DAiChat: React.FC<Viewer3DAiChatProps> = ({
  isOpen,
  onClose,
  darkStudio,
  hasModel,
  modelName,
  groupCount,
  getSceneContext,
  captureViewportForAi,
  executeFunctionCalls,
}) => {
  const [messages, setMessages] = useState<Viewer3DAiMessage[]>([INITIAL_GREETING]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [visionEnabled, setVisionEnabled] = useState(true);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen, messages.length, sending]);

  if (!isOpen) return null;

  const handleClear = () => {
    if (sending) return;
    setMessages([INITIAL_GREETING]);
  };

  const handleSend = async (overrideText?: string) => {
    const promptText = (overrideText ?? input).trim();
    if (!promptText || sending) return;

    if (!overrideText) {
      setInput("");
    }

    const userMsg: Viewer3DAiMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      text: promptText,
    };

    const historyForApi: Viewer3DChatHistoryTurn[] = messages
      .filter((m) => m.id !== "welcome" && !m.isError)
      .slice(-8)
      .map((m) => ({
        role: m.role,
        text: m.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    setSending(true);
    setStatusText(visionEnabled && hasModel ? "AI đang quan sát khung 3D..." : "AI đang phân tích...");

    try {
      const initialContext = getSceneContext();
      const viewportSnapshot =
        visionEnabled && hasModel ? captureViewportForAi() : undefined;

      const turn1 = await callViewer3DAi({
        message: promptText,
        history: historyForApi,
        sceneContext: initialContext,
        viewportImageBase64: viewportSnapshot,
      });

      const collectedLogs: Viewer3DActionLog[] = [];
      let finalReply = turn1.reply?.trim() || "";

      if (turn1.functionCalls.length > 0) {
        setStatusText(`Đang thực thi ${turn1.functionCalls.length} thao tác trên mô hình 3D...`);
        const exec1 = await executeFunctionCalls(turn1.functionCalls);
        collectedLogs.push(...exec1.logs);

        // Give React state one frame to flush before reading updated sceneContext
        await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));

        setStatusText("AI đang tổng hợp kết quả...");
        const updatedContext = getSceneContext();
        const turn2 = await callViewer3DAi({
          message: promptText,
          history: historyForApi,
          sceneContext: updatedContext,
          viewportImageBase64: viewportSnapshot,
          continuation: {
            originalMessage: promptText,
            assistantSteps: turn1.assistantSteps,
            functionResults: exec1.results,
          },
        });

        // Support one chained follow-up tool round if needed
        if (turn2.functionCalls.length > 0) {
          setStatusText(`Đang thực thi tiếp ${turn2.functionCalls.length} thao tác...`);
          const exec2 = await executeFunctionCalls(turn2.functionCalls);
          collectedLogs.push(...exec2.logs);
          await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));

          const turn3 = await callViewer3DAi({
            message: promptText,
            history: historyForApi,
            sceneContext: getSceneContext(),
            viewportImageBase64: viewportSnapshot,
            continuation: {
              originalMessage: promptText,
              assistantSteps: [
                ...turn1.assistantSteps,
                ...exec1.results,
                ...turn2.assistantSteps,
              ],
              functionResults: exec2.results,
            },
          });
          finalReply = turn3.reply?.trim() || finalReply;
        } else {
          finalReply = turn2.reply?.trim() || finalReply;
        }
      }

      if (!finalReply) {
        finalReply =
          collectedLogs.length > 0
            ? `Đã hoàn tất ${collectedLogs.filter((l) => l.ok).length}/${collectedLogs.length} thao tác theo yêu cầu của bạn.`
            : "Tôi đã xử lý xong yêu cầu của bạn.";
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: "model",
          text: finalReply,
          actions: collectedLogs.length > 0 ? collectedLogs : undefined,
        },
      ]);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : "Không thể kết nối Trợ lý AI 3D. Vui lòng thử lại.";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "model",
          text: errMsg,
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
      setStatusText("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <aside
      className="pointer-events-auto absolute inset-x-2 sm:right-auto sm:left-3 top-3 max-lg:top-[64px] bottom-3 max-lg:bottom-[84px] z-30 sm:w-[380px] sm:max-w-[calc(100%-24px)] flex flex-col rounded-[12px] border border-line bg-surface text-ink shadow-modal overflow-hidden select-text"
      aria-label="Trợ lý AI 3D"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-line shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles className="w-5 h-5 text-accent shrink-0" />
          <div className="min-w-0">
            <div className="text-[14.5px] font-semibold leading-tight truncate text-ink">
              Trợ lý AI 3D
            </div>
            <div className="text-xs truncate text-ink-muted" title={modelName}>
              {hasModel
                ? `${modelName || "Mô hình 3D"} · ${groupCount} khối`
                : "Chưa nạp file 3D"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setVisionEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 h-7 max-lg:h-10 rounded-md text-xs font-semibold border transition-tactile ${
              visionEnabled
                ? "bg-accent-soft border-accent-border text-accent"
                : "bg-surface border-line text-ink-muted hover:text-ink"
            }`}
            aria-label={
              visionEnabled
                ? "Tắt chế độ AI nhìn khung hình 3D"
                : "Bật chế độ AI nhìn khung hình 3D"
            }
            aria-pressed={visionEnabled}
            title={
              visionEnabled
                ? "Đang bật: AI nhìn trực tiếp khung hình 3D hiện tại"
                : "Đang tắt: AI chỉ đọc số liệu kích thước 3D (nhanh hơn)"
            }
          >
            {visionEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="max-sm:hidden">Nhìn 3D</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            disabled={sending || messages.length <= 1}
            className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-tactile disabled:opacity-40"
            title="Xóa lịch sử hội thoại"
            aria-label="Xóa lịch sử hội thoại"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-tactile"
            title="Đóng Trợ lý AI 3D"
            aria-label="Đóng Trợ lý AI 3D"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-canvas">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
          >
            <div
              className={`max-w-[92%] rounded-[10px] px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === "user"
                  ? "bg-accent text-accent-ink rounded-tr-xs"
                  : msg.isError
                  ? "bg-danger-soft border border-danger-border text-danger rounded-tl-xs"
                  : "bg-surface border border-line text-ink rounded-tl-xs"
              }`}
            >
              {msg.actions && msg.actions.length > 0 && (
                <div className="mb-2 pb-2 border-b border-line space-y-1.5">
                  <div className="flex items-center gap-1 text-xs font-semibold text-accent">
                    <Wand2 className="w-3 h-3" />
                    <span>Đã thực thi trên 3D ({msg.actions.length})</span>
                  </div>
                  {msg.actions.map((act) => (
                    <div
                      key={act.id}
                      className={`flex items-start gap-1.5 rounded-lg px-2 py-1 text-xs border ${
                        act.ok
                          ? "bg-success-soft text-success border-success-border"
                          : "bg-danger-soft text-danger border-danger-border"
                      }`}
                    >
                      {act.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold leading-snug">{act.label}</div>
                        {act.detail && (
                          <div className="text-xs opacity-85 leading-snug mt-0.5">
                            {act.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {msg.role === "user" ? (
                <p className="whitespace-pre-wrap">{msg.text}</p>
              ) : (
                <div
                  className={`prose prose-xs max-w-none [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0.5 ${
                    darkStudio ? "prose-invert" : "prose-slate"
                  }`}
                >
                  <ReactMarkdown>{msg.text}</ReactMarkdown>
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Quick suggestions on first open */}
        {messages.length === 1 && hasModel && !sending && (
          <div className="pt-1 space-y-1.5">
            <div className="text-xs font-semibold text-ink-muted">Gợi ý lệnh nhanh:</div>
            <div className="flex flex-col gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleSend(q)}
                  className="text-left px-3 py-2 rounded-lg border border-line bg-surface text-ink-secondary hover:border-accent-border hover:text-ink text-[13.5px] transition-tactile"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {sending && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-2 rounded-[10px] rounded-tl-xs border border-line bg-surface px-3.5 py-2.5 text-xs">
              <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
              <span className="text-ink-muted">{statusText || "Đang xử lý..."}</span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input Footer */}
      <div className="p-3 border-t border-line bg-surface shrink-0">
        <div className="flex items-end gap-1.5 rounded-lg border border-line-strong bg-canvas p-1.5 transition-tactile focus-within:border-accent">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Yêu cầu cho Trợ lý AI"
            rows={1}
            placeholder={
              hasModel
                ? "VD: gắn MDF sơn cho các vách"
                : "Hỏi về quy cách, vật liệu..."
            }
            className="flex-1 max-h-28 min-h-[36px] resize-none bg-transparent px-2 py-1.5 text-xs text-ink placeholder:text-ink-muted outline-none"
          />
          <button
            type="button"
            onClick={() => handleSend()}
            disabled={!input.trim() || sending}
            className="w-8 h-8 max-lg:w-10 max-lg:h-10 inline-flex items-center justify-center rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-40 disabled:cursor-not-allowed transition-tactile shrink-0"
            title="Gửi yêu cầu (Enter)"
            aria-label="Gửi yêu cầu"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
