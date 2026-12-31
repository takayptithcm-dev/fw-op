import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { mcpCommands, mcpJson, mcpPrompt, type McpLaunch } from "../../utils/mcpConfig";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { setMcpEnabled, useMcpLink } from "../../utils/mcpLink";

type TabId = "prompt" | "terminal" | "json";
const TABS: { id: TabId; label: string; hint: string }[] = [
  { id: "prompt", label: "Dán vào chat", hint: "Copy rồi dán vào khung chat của Claude Code, Codex, Cursor... Agent sẽ tự cài kết nối." },
  { id: "terminal", label: "Dán vào Terminal", hint: "Dùng khi muốn tự cài. Mỗi dòng cho một Agent." },
  { id: "json", label: "mcp.json", hint: "Dùng cho Agent cần sửa file cấu hình, như Claude Desktop, Cursor, Windsurf. Nếu file đã có mục mcpServers thì chỉ thêm phần \"fwop\"." },
];

function CopyBlock({ text, label, onCopied }: { text: string; label: string; onCopied: () => void }) {
  const [copied, setCopied] = useState(false);
  const boxRef = useRef<HTMLPreElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Trình duyệt chặn copy: bôi đen sẵn để bấm Ctrl+C
      const range = document.createRange();
      if (boxRef.current) range.selectNodeContents(boxRef.current);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    onCopied();
  };
  return (
    <div className="rounded-lg border border-line-strong bg-surface-sunken">
      <div className="flex items-center justify-between gap-2 pl-3 pr-1.5 py-1.5 border-b border-line">
        <span className="text-xs font-medium text-ink-secondary">{label}</span>
        <button
          type="button"
          onClick={copy}
          className="btn btn-sm btn-main"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? "Đã copy" : "Copy"}
        </button>
      </div>
      <pre ref={boxRef} tabIndex={0} className="max-h-[34vh] overflow-auto p-3 text-xs leading-relaxed font-mono text-ink whitespace-pre-wrap break-words">
        {text}
      </pre>
    </div>
  );
}

/** Kết nối FW.Op với Claude, Codex, Cursor... qua MCP */
export default function ConnectAgentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const link = useMcpLink();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, open);
  const [tab, setTab] = useState<TabId>("prompt");
  const [launch, setLaunch] = useState<McpLaunch | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    fetch("/api/mcp/info")
      .then(async (r) => {
        const info = (await r.json()) as McpLaunch & { ready?: boolean; error?: string };
        if (!r.ok || !info.ready) throw new Error(info.error || "Máy chủ không tạo được mã khoá. Hãy tắt rồi mở lại app.");
        setLaunch(info);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error && !(err instanceof TypeError) && !(err instanceof SyntaxError) ? err.message : "Không liên lạc được với máy chủ của app. Hãy tắt rồi mở lại CHAY_APP.bat.")
      );
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;
  const turnOn = () => !link.enabled && setMcpEnabled(true);
  const status = !link.enabled
    ? "Đang tắt. Agent chưa điều khiển được app."
    : !link.online
    ? "Đang nối lại với máy chủ..."
    : link.lastAgent
    ? `Đang bật. ${link.lastAgent} vừa gọi lúc ${new Date(link.lastAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}.`
    : "Đang bật, chờ Agent gọi tới.";

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-scrim p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-agent-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[660px] max-h-[88vh] overflow-hidden rounded-[14px] border border-line bg-surface shadow-modal flex flex-col"
      >
        <div className="shrink-0 flex items-center gap-2 pl-6 pr-4 py-3.5 border-b border-line">
          <h2 id="connect-agent-title" className="text-[18px] font-semibold text-ink flex-1">Kết nối AI (MCP)</h2>
          <button type="button" onClick={onClose} className="btn btn-bare btn-icon" aria-label="Đóng">
            <X />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-6 py-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p id="mcp-switch" className="text-[14.5px] font-semibold text-ink">Cho phép Agent điều khiển FW.Op</p>
              <p role="status" className="mt-0.5 text-xs text-ink-secondary">{status}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={link.enabled}
              aria-labelledby="mcp-switch"
              onClick={() => setMcpEnabled(!link.enabled)}
              className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${link.enabled ? "bg-accent" : "bg-line-strong"}`}
            >
              <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${link.enabled ? "translate-x-5" : ""}`} />
            </button>
          </div>

          {error ? (
            <p role="alert" className="rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-ink">{error}</p>
          ) : (
            <div className="space-y-3">
              <div role="tablist" aria-label="Cách kết nối" className="grid grid-cols-3 border-b border-line">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={`h-9 max-lg:h-11 -mb-px border-b-2 text-[13px] font-semibold ${tab === t.id ? "border-accent text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <p className="text-xs leading-relaxed text-ink-secondary">{TABS.find((t) => t.id === tab)?.hint}</p>
              {!launch ? (
                <p className="py-6 text-center text-xs text-ink-muted">Đang lấy thông tin kết nối...</p>
              ) : tab === "prompt" ? (
                <CopyBlock key="prompt" label="Lệnh chat" text={mcpPrompt(launch)} onCopied={turnOn} />
              ) : tab === "json" ? (
                <CopyBlock key="json" label="mcp.json" text={mcpJson(launch)} onCopied={turnOn} />
              ) : (
                mcpCommands(launch).map((c) => <CopyBlock key={c.agent} label={c.agent} text={c.line} onCopied={turnOn} />)
              )}
            </div>
          )}

          <ul className="space-y-1 text-xs leading-relaxed text-ink-muted list-disc pl-4">
            <li>Bấm Copy thì cổng tự bật. Cài xong, khởi động lại phiên chat của Agent.</li>
            <li>Khi dùng, FW.Op phải đang chạy và đã mở file 3D.</li>
            <li>Chỉ Agent chạy trên máy này nối được. claude.ai trên web và điện thoại không dùng được.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
