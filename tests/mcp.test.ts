import test from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import express from "express";
import { mountMcpBridge } from "../tools/mcp/bridge";
import { mcpCommands, mcpJson, mcpPrompt } from "../src/utils/mcpConfig";
import { runMcpTool, type McpScene } from "../src/utils/mcpLink";

const SCRIPT = path.resolve("tools/mcp/fwop-mcp.mjs");
const WIN = { command: "C:\\Program Files\\nodejs\\node.exe", script: "C:\\Users\\Admin\\Desktop\\FW SX\\FW SX\\tools\\mcp\\fwop-mcp.mjs" };

test("nội dung copy: JSON đọc lại ra đúng đường dẫn Windows có dấu cách", () => {
  assert.deepEqual(JSON.parse(mcpJson(WIN)).mcpServers.fwop, { command: WIN.command, args: [WIN.script] });
  const line = mcpPrompt(WIN).split("\n").find((l) => l.startsWith('"fwop"'))!;
  assert.deepEqual(JSON.parse(`{${line}}`).fwop.args, [WIN.script]);
  for (const c of mcpCommands(WIN)) assert.ok(c.line.endsWith(`-- "${WIN.command}" "${WIN.script}"`));
});

/* ---------- máy chủ thật + fwop-mcp.mjs thật ---------- */
async function setup(timeoutMs = 5000) {
  process.env.FWOP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "fwop-"));
  const app = express();
  app.use(express.json());
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  mountMcpBridge(app, port, timeoutMs);
  const base = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn(process.execPath, [SCRIPT], { env: process.env });
  let buf = "";
  const waits = new Map<number, (m: any) => void>();
  child.stdout!.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waits.get(m.id)?.(m);
    }
  });
  let n = 0;
  const rpc = (method: string, params?: unknown) =>
    new Promise<any>((r) => { const id = ++n; waits.set(id, r); child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\r\n"); });
  const token = JSON.parse(fs.readFileSync(path.join(process.env.FWOP_HOME, "mcp.json"), "utf8")).token as string;
  return { base, port, rpc, token, stop: () => { child.kill(); server.closeAllConnections(); server.close(); } };
}
/** Giả làm cửa sổ FW.Op */
async function fakeWindow(base: string, id: string, answer: (job: any) => unknown) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/api/mcp/events?id=${id}`, { signal: ctl.signal });
  (async () => {
    let buf = "";
    for await (const chunk of res.body as any) {
      buf += Buffer.from(chunk).toString();
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const ev = buf.slice(0, i); buf = buf.slice(i + 2);
        if (!ev.startsWith("data: ")) continue;
        const job = JSON.parse(ev.slice(6));
        const result = answer(job);
        if (result) await fetch(`${base}/api/mcp/result`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: job.callId, result }) });
      }
    }
  })().catch(() => {});
  return () => ctl.abort();
}

test("Agent bắt tay, lấy danh sách lệnh, gọi lệnh và nhận kết quả từ cửa sổ app", async () => {
  const s = await setup();
  try {
    const init = await s.rpc("initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "claude-code" } });
    assert.equal(init.result.protocolVersion, "2025-03-26");
    const { tools } = (await s.rpc("tools/list")).result;
    const by = new Map<string, any>(tools.map((t: any) => [t.name, t]));
    assert.ok(by.has("get_model") && by.has("assign_production_specs") && !by.has("sync_specs_to_bom"));
    assert.ok(!by.get("open_drawings").inputSchema.properties.mode.enum.includes("add_to_bvkt"));
    assert.ok(!/cnc_|file cắt/i.test(JSON.stringify(tools)), "phần cắt CNC đã bỏ, Agent không được thấy lệnh cũ");
    assert.equal(by.get("get_model").annotations.readOnlyHint, true);
    assert.equal(by.get("remove_production_specs").annotations.destructiveHint, true);

    const off = await s.rpc("tools/call", { name: "get_status", arguments: {} });
    assert.ok(off.result.isError && /chưa bật cổng/.test(off.result.content[0].text));

    let seen: any;
    await fakeWindow(s.base, "window-aaaa", (job) => ((seen = job), job.tool === "get_screenshot" ? { ok: true, image: "data:image/jpeg;base64,QUJD" } : { ok: true, hi: 1 }));
    const ok = await s.rpc("tools/call", { name: "get_model", arguments: { search: "vách" } });
    assert.deepEqual([JSON.parse(ok.result.content[0].text).hi, ok.result.isError, seen.args.search, seen.agent], [1, false, "vách", "claude-code"]);
    const img = await s.rpc("tools/call", { name: "get_screenshot" });
    assert.deepEqual(img.result.content[0], { type: "image", mimeType: "image/jpeg", data: "QUJD" });
    assert.equal((await s.rpc("tools/call", { name: "rm_rf" })).error.code, -32602);
    assert.equal((await s.rpc("resources/list")).error.code, -32601);
  } finally { s.stop(); }
});

test("nhiều cửa sổ: lệnh vào cửa sổ dùng gần nhất; cửa sổ đóng giữa chừng thì báo ngay", async () => {
  const s = await setup();
  try {
    await fakeWindow(s.base, "window-aaaa", () => ({ ok: true, w: "a" }));
    const closeB = await fakeWindow(s.base, "window-bbbb", () => null);
    const p = s.rpc("tools/call", { name: "get_status" });
    await new Promise((r) => setTimeout(r, 200)); closeB();
    assert.match((await p).result.content[0].text, /vừa đóng/);
    assert.match((await s.rpc("tools/call", { name: "get_status" })).result.content[0].text, /"w":"a"/);
  } finally { s.stop(); }
});

test("app không trả lời thì hết giờ, không treo", async () => {
  const s = await setup(300);
  try {
    await fakeWindow(s.base, "window-aaaa", () => null);
    assert.match((await s.rpc("tools/call", { name: "get_status" })).result.content[0].text, /không trả lời kịp/);
  } finally { s.stop(); }
});

test("chặn: thiếu mã khoá, trang web lạ, tên miền giả trỏ về localhost", async () => {
  const s = await setup();
  const raw = (method: string, p: string, headers: Record<string, string>) =>
    new Promise<number>((r) => { const q = http.request({ host: "127.0.0.1", port: s.port, path: p, method, headers: { "Content-Type": "application/json", ...headers } }, (x) => { r(x.statusCode!); x.destroy(); }); q.end(method === "POST" ? "{}" : undefined); });
  try {
    const host = `localhost:${s.port}`, key = { "x-fwop-token": s.token };
    assert.equal(await raw("POST", "/api/mcp/call", { host }), 403);
    assert.equal(await raw("POST", "/api/mcp/call", { host, ...key, origin: `http://${host}` }), 403);
    assert.equal(await raw("POST", "/api/mcp/call", { host: "evil.com", ...key }), 403);
    assert.equal(await raw("POST", "/api/mcp/call", { host, ...key }), 200);
    assert.equal(await raw("GET", "/api/mcp/events?id=window-evil", { host, "sec-fetch-site": "cross-site" }), 403);
    assert.equal(await raw("GET", "/api/mcp/info", { host: "evil.com" }), 403);
    assert.equal(await raw("POST", "/api/mcp/result", { host, origin: "http://evil.com" }), 403);
  } finally { s.stop(); }
});

test("app chưa chạy: lỗi chỉ cách mở app", async () => {
  const s = await setup(); s.stop();
  const s2 = await setup();
  try {
    fs.writeFileSync(path.join(process.env.FWOP_HOME!, "mcp.json"), JSON.stringify({ port: s.port, token: "x" }));
    assert.match((await s2.rpc("tools/call", { name: "get_status" })).result.content[0].text, /CHAY_APP\.bat/);
  } finally { s2.stop(); }
});

test("mã khoá giữ nguyên qua các lần chạy app", async () => {
  const s = await setup();
  try {
    mountMcpBridge(express(), 1234);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(process.env.FWOP_HOME!, "mcp.json"), "utf8")), { port: 1234, token: s.token });
  } finally { s.stop(); }
});

test("đọc mô hình: lọc khối chưa gắn, tìm theo tên; chưa mở file thì báo", async () => {
  const g = (id: string, name: string, spec?: string) => ({ id, name, meshCount: 1, wMm: 1, hMm: 2, dMm: 3, minYMm: 0, hidden: false, selected: false, hasSpec: Boolean(spec), specSummary: spec });
  const calls: string[] = [];
  const scene = {
    getContext: () => ({ hasModel: true, modelName: "a.skp", totalGroups: 2, groups: [g("1", "Vách", "MDF"), g("2", "Quầy")], savedNotes: [], specPresets: [] }),
    capture: () => undefined, reveal: () => calls.push("reveal"), notify: (m: string) => calls.push(m),
    execute: async (c: any[]) => ({ results: [{ type: "function_result", call_id: "mcp", name: c[0].name, result: '{"ok":true,"detail":"x"}' }], logs: [{ id: "1", toolName: c[0].name, label: "Đã chọn", ok: true }] }),
  } as unknown as McpScene;
  assert.deepEqual(((await runMcpTool(scene, "get_model", { onlyWithoutSpec: true }, "A")).groups as any[]).map((x) => x.groupId), ["2"]);
  assert.deepEqual(((await runMcpTool(scene, "get_model", { search: "VÁCH" }, "A")).groups as any[]).map((x) => x.spec), ["MDF"]);
  assert.deepEqual(calls, []);
  assert.equal((await runMcpTool(scene, "select_groups", {}, "Codex")).message, "Đã chọn");
  assert.deepEqual(calls, ["reveal", "Codex: Đã chọn"]);
  assert.match(String((await runMcpTool(undefined, "get_model", {}, "A")).error), /chưa mở file 3D/);
});
