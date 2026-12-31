/**
 * Cổng MCP phía máy chủ của app.
 *
 *   Claude / Codex / Cursor  →  fwop-mcp.mjs (stdio)  →  /api/mcp/call  →  trình duyệt đang mở FW.Op
 *
 * Mô hình 3D nằm trong trình duyệt nên máy chủ chỉ chuyển lệnh: đẩy xuống qua SSE, nhận kết quả qua POST.
 * An toàn: chỉ nhận kết nối từ chính máy này; phía Agent phải có mã khoá trong thư mục người dùng;
 * phía trình duyệt phải là trang của app (chặn trang web lạ gọi vào localhost).
 */
import { randomBytes, randomUUID, timingSafeEqual } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { Express, NextFunction, Request, Response } from "express";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function mcpHomeFile(): string {
  return path.join(process.env.FWOP_HOME || path.join(os.homedir(), ".fwop"), "mcp.json");
}

/** Mã khoá giữ nguyên qua các lần chạy để khỏi phải kết nối lại; ghi kèm cổng đang chạy cho fwop-mcp.mjs đọc. */
function prepareToken(port: number): string {
  const file = mcpHomeFile();
  let token = "";
  try {
    const old = JSON.parse(fs.readFileSync(file, "utf8")) as { token?: unknown };
    if (typeof old.token === "string" && old.token.length >= 32) token = old.token;
  } catch {
    // Lần đầu chạy
  }
  token ||= randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ port, token }), { mode: 0o600 });
  return token;
}

function isLocal(req: Request): boolean {
  if (!LOOPBACK.has(req.socket.remoteAddress || "")) return false;
  const host = (req.headers.host || "").replace(/:\d+$/, "");
  return LOCAL_HOSTS.has(host);
}

function isOwnPage(req: Request): boolean {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  const origin = req.headers.origin;
  return !origin || origin === `http://${req.headers.host}`;
}

export function mountMcpBridge(app: Express, port: number, callTimeoutMs = 120_000): void {
  let token = "";
  try {
    token = prepareToken(port);
  } catch (err) {
    console.error("Không ghi được mã khoá MCP, cổng MCP bị tắt:", err);
  }

  /** Cửa sổ FW.Op đang bật cổng; cửa sổ dùng gần nhất đứng cuối */
  const windows = new Map<string, Response>();
  const pending = new Map<string, { windowId: string; finish: (body: unknown, status?: number) => void }>();

  const browserOnly = (req: Request, res: Response, next: NextFunction) => {
    if (isLocal(req) && isOwnPage(req)) return next();
    res.status(403).json({ error: "Cổng MCP chỉ dùng được trên chính máy đang chạy FW.Op." });
  };

  app.get("/api/mcp/info", browserOnly, (_req, res) => {
    res.json({
      ready: Boolean(token),
      command: process.execPath,
      script: path.join(process.cwd(), "tools", "mcp", "fwop-mcp.mjs"),
    });
  });

  app.get("/api/mcp/events", browserOnly, (req, res) => {
    const id = String(req.query.id || "");
    if (!/^[\w-]{8,64}$/.test(id)) return void res.status(400).end();
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write("retry: 1500\n\n");
    windows.get(id)?.end();
    windows.set(id, res);
    const beat = setInterval(() => res.write(": .\n\n"), 20_000);
    req.on("close", () => {
      clearInterval(beat);
      if (windows.get(id) !== res) return;
      windows.delete(id);
      for (const job of [...pending.values()])
        if (job.windowId === id) job.finish({ ok: false, error: "Cửa sổ FW.Op vừa đóng hoặc tải lại. Hãy thử lại." });
    });
  });

  app.post("/api/mcp/focus", browserOnly, (req, res) => {
    const id = String(req.body?.id || "");
    const win = windows.get(id);
    if (win) {
      windows.delete(id);
      windows.set(id, win);
    }
    res.status(204).end();
  });

  app.post("/api/mcp/result", browserOnly, (req, res) => {
    pending.get(String(req.body?.callId || ""))?.finish(req.body?.result ?? { ok: false, error: "Không có kết quả." });
    res.status(204).end();
  });

  app.post("/api/mcp/call", (req, res) => {
    const given = Buffer.from(String(req.headers["x-fwop-token"] || ""));
    const wanted = Buffer.from(token);
    // Trình duyệt luôn gửi Origin / Sec-Fetch-Site khi POST: Agent thì không, nên có là từ chối
    const fromBrowser = Boolean(req.headers.origin || req.headers["sec-fetch-site"]);
    if (!token || fromBrowser || !isLocal(req) || given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      res.status(403).json({ ok: false, error: "Sai mã khoá hoặc không phải kết nối trong máy." });
      return;
    }
    const target = [...windows.entries()].pop();
    if (!target) {
      res.json({
        ok: false,
        error: "FW.Op đang chạy nhưng chưa bật cổng kết nối. Trong FW.Op, mở menu Công cụ, chọn Kết nối AI (MCP), rồi bật cổng.",
      });
      return;
    }
    const [windowId, win] = target;
    const callId = randomUUID();
    const finish = (body: unknown) => {
      if (!pending.delete(callId)) return;
      clearTimeout(timer);
      if (!res.writableEnded) res.json(body);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: "FW.Op không trả lời kịp. Lệnh có thể vẫn đang chạy, hãy đọc lại mô hình trước khi thử lại." }),
      callTimeoutMs
    );
    pending.set(callId, { windowId, finish });
    const { tool, args, agent } = req.body ?? {};
    win.write(`data: ${JSON.stringify({ callId, tool: String(tool || ""), args: args ?? {}, agent: String(agent || "Agent").slice(0, 60) })}\n\n`);
  });
}
