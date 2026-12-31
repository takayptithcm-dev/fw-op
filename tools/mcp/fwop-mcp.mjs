#!/usr/bin/env node
/**
 * Cổng MCP của FW.Op (stdio). Agent tự chạy file này, bạn không cần mở bằng tay.
 * Không cần cài thêm thư viện. App FW.Op phải đang mở và đã bật cổng: Công cụ > Kết nối AI (MCP).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const homeFile = path.join(process.env.FWOP_HOME || path.join(os.homedir(), ".fwop"), "mcp.json");
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const NOT_RUNNING = "FW.Op chưa chạy. Hãy mở CHAY_APP.bat, mở file 3D, rồi thử lại.";

const READ_ONLY = new Set(["get_status", "get_model", "list_spec_presets", "get_screenshot"]);
const DESTRUCTIVE = new Set(["assign_production_specs", "remove_production_specs", "ungroup_groups", "rename_groups", "measure_between_groups"]);

function buildTools() {
  const own = [
    { name: "get_status", description: "Xem FW.Op có đang mở, đã nạp mô hình 3D nào chưa.", inputSchema: { type: "object", properties: {} } },
    {
      name: "get_model",
      description:
        "Đọc mô hình 3D đang mở: danh sách khối (groupId, tên, rộng/cao/sâu theo mm, đang ẩn hay không, quy cách sản xuất đã gắn) và ghi chú đã lưu. Gọi lệnh này trước để lấy groupId.",
      inputSchema: {
        type: "object",
        properties: {
          search: { type: "string", description: "Chỉ lấy khối có tên chứa chữ này." },
          onlyWithoutSpec: { type: "boolean", description: "Chỉ lấy khối chưa gắn quy cách sản xuất." },
        },
      },
    },
    { name: "list_spec_presets", description: "Danh sách mẫu quy cách sản xuất của xưởng (presetId, nhóm, nội dung), gồm cả mẫu tự tạo.", inputSchema: { type: "object", properties: {} } },
    { name: "get_screenshot", description: "Chụp khung nhìn 3D hiện tại để xem.", inputSchema: { type: "object", properties: {} } },
  ];
  const viewer = JSON.parse(fs.readFileSync(path.join(here, "tools3d.json"), "utf8"))
    // Các lệnh gắn với phần hồ sơ BOM cũ, màn 3D hiện không dùng
    .filter((t) => t.name !== "sync_specs_to_bom")
    .map((t) => {
      const schema = structuredClone(t.parameters);
      const p = schema.properties || {};
      const drop = (key, ...values) => p[key]?.enum && (p[key].enum = p[key].enum.filter((v) => !values.includes(v)));
      drop("mode", "add_to_bvkt");
      drop("action", "addToRender");
      drop("format", "bvkt");
      return { name: t.name, description: t.description, inputSchema: schema };
    });
  return [...own, ...viewer].map((t) => ({
    ...t,
    annotations: { readOnlyHint: READ_ONLY.has(t.name), destructiveHint: DESTRUCTIVE.has(t.name), openWorldHint: false },
  }));
}

const TOOLS = buildTools();
let agent = "Agent";

async function callApp(tool, args) {
  let link;
  try {
    link = JSON.parse(fs.readFileSync(homeFile, "utf8"));
  } catch {
    return { ok: false, error: NOT_RUNNING };
  }
  try {
    const res = await fetch(`http://127.0.0.1:${link.port}/api/mcp/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-fwop-token": link.token },
      body: JSON.stringify({ tool, args, agent }),
    });
    return await res.json();
  } catch {
    return { ok: false, error: NOT_RUNNING };
  }
}

async function handle(method, params) {
  switch (method) {
    case "initialize":
      agent = params?.clientInfo?.title || params?.clientInfo?.name || agent;
      return {
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "fwop", title: "FW.Op", version: "1.0.0" },
        instructions:
          "FW.Op là app của xưởng gian hàng: mở file 3D, gắn quy cách sản xuất cho từng khối, xuất bản vẽ kỹ thuật (BVKT) và bản vẽ AutoCAD. Gọi get_model trước để lấy groupId, không tự bịa id. Ưu tiên mẫu trong list_spec_presets. Hỏi người dùng trước khi gỡ quy cách, tách nhóm hoặc ghi đè quy cách đã có. File xuất ra nằm trong thư mục Tải xuống của trình duyệt. Người dùng nói tiếng Việt.",
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call": {
      const name = params?.name;
      if (!TOOLS.some((t) => t.name === name)) throw Object.assign(new Error(`Không có lệnh ${name}`), { code: -32602 });
      const out = await callApp(name, params.arguments || {});
      const image = /^data:(image\/\w+);base64,(.+)$/s.exec(out?.image || "");
      if (image) return { content: [{ type: "image", mimeType: image[1], data: image[2] }] };
      return { content: [{ type: "text", text: JSON.stringify(out) }], isError: out?.ok === false };
    }
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line.replace(/^\uFEFF/, ""));
  } catch {
    return send({ id: null, error: { code: -32700, message: "Parse error" } });
  }
  if (msg?.id === undefined || msg.id === null || !msg.method) return; // thông báo hoặc phản hồi: không cần trả lời
  try {
    send({ id: msg.id, result: await handle(msg.method, msg.params) });
  } catch (err) {
    send({ id: msg.id, error: { code: err.code || -32603, message: err.message } });
  }
});
