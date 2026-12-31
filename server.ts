import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import { timingSafeEqual } from "crypto";
import fs from "fs";
import path from "path";
import { GoogleGenAI, Type } from "@google/genai";
import { mountMcpBridge } from "./tools/mcp/bridge";

const app = express();
const PORT = Number(process.env.PORT) || 3000;
// `npm start` truyền --prod (chạy được cả Windows, không cần NODE_ENV=... trong script)
const IS_PROD = process.env.NODE_ENV === "production" || process.argv.includes("--prod");
// Dev: chỉ nghe trên máy này. Production (container/Cloud Run): nghe mọi địa chỉ. Ghi đè bằng HOST=...
const HOST = process.env.HOST || (IS_PROD ? "0.0.0.0" : "127.0.0.1");

app.disable("x-powered-by");
// Ảnh render/khung nhìn gửi dạng base64 nên cần giới hạn lớn, nhưng chỉ cho các route /api
app.use("/api", express.json({ limit: "50mb" }));

/**
 * Giới hạn tần suất gọi AI theo IP (cửa sổ trượt trong bộ nhớ) để tránh bị gọi dồn làm tốn quota Gemini.
 * Mặc định 20 lượt/phút, chỉnh bằng AI_RATE_LIMIT_PER_MIN.
 */
const AI_RATE_LIMIT = Math.max(1, Number(process.env.AI_RATE_LIMIT_PER_MIN) || 20);
const aiHits = new Map<string, number[]>();
app.use("/api/gemini", (req, res, next) => {
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const recent = (aiHits.get(key) || []).filter((t) => now - t < 60_000);
  if (recent.length >= AI_RATE_LIMIT) {
    const retryAfter = Math.ceil((60_000 - (now - recent[0])) / 1000);
    res.setHeader("Retry-After", String(retryAfter));
    res.status(429).json({ error: `Bạn gửi yêu cầu AI quá nhanh. Thử lại sau ${retryAfter} giây.` });
    return;
  }
  recent.push(now);
  aiHits.set(key, recent);
  if (aiHits.size > 5000) {
    for (const [k, times] of aiHits) {
      if (!times.length || now - times[times.length - 1] > 60_000) aiHits.delete(k);
    }
  }
  next();
});

/** Mã PIN chỉ nằm trên máy chủ (APP_PIN trong file .env), không gửi xuống trình duyệt */
const APP_PIN = (process.env.APP_PIN || "").trim();
const pinMisses = new Map<string, number[]>();
app.post("/api/pin", (req: Request, res: Response) => {
  if (!APP_PIN) {
    res.status(503).json({ error: "Chưa đặt mã PIN. Thêm dòng APP_PIN=... vào file .env rồi chạy lại app." });
    return;
  }
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const misses = (pinMisses.get(key) || []).filter((t) => now - t < 60_000);
  if (misses.length >= 5) {
    res.status(429).json({ error: "Nhập sai quá nhiều lần. Đợi 1 phút rồi thử lại." });
    return;
  }
  const given = Buffer.from(String((req.body as { pin?: unknown } | undefined)?.pin ?? ""));
  const wanted = Buffer.from(APP_PIN);
  if (given.length === wanted.length && timingSafeEqual(given, wanted)) {
    pinMisses.delete(key);
    res.json({ ok: true });
    return;
  }
  pinMisses.set(key, [...misses, now]);
  res.status(401).json({ error: "Mã PIN không chính xác." });
});

/** Lịch sử chat từ trình duyệt: chỉ giữ role user/model và phần text, tối đa 30 lượt gần nhất. */
function sanitizeChatHistory(history: unknown): Array<{ role: "user" | "model"; parts: { text: string }[] }> {
  if (!Array.isArray(history)) return [];
  const out: Array<{ role: "user" | "model"; parts: { text: string }[] }> = [];
  for (const h of history) {
    if (!h || typeof h !== "object") continue;
    const role = (h as { role?: unknown }).role;
    if (role !== "user" && role !== "model") continue;
    const rawParts = (h as { parts?: unknown }).parts;
    if (!Array.isArray(rawParts)) continue;
    const parts = rawParts
      .map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : null))
      .filter((t): t is string => t !== null && t.trim().length > 0)
      .map((text) => ({ text: text.slice(0, 8000) }));
    if (parts.length) out.push({ role, parts });
  }
  return out.slice(-30);
}

/** Đọc JSON model trả về; chịu được trường hợp model bọc trong ```json ... ``` */
function parseModelJson(raw: string | undefined): unknown {
  let text = (raw || "").trim();
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) text = fence[1].trim();
  if (!text) throw new Error("AI không trả về nội dung.");
  return JSON.parse(text);
}

let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return aiClient;
}

function parseDataUrl(img: string): { data: string; mimeType: string } | null {
  if (typeof img !== "string") return null;
  const commaIdx = img.indexOf(",");
  const colonIdx = img.indexOf(":");
  const semiIdx = img.indexOf(";");
  if (commaIdx === -1 || colonIdx === -1 || semiIdx === -1 || semiIdx <= colonIdx) {
    return null;
  }
  return {
    mimeType: img.substring(colonIdx + 1, semiIdx),
    data: img.slice(commaIdx + 1),
  };
}

app.post("/api/gemini/chat", async (req: Request, res: Response) => {
  try {
    const { history, message, knowledgeBase } = req.body ?? {};
    if (typeof message !== "string" || !message.trim()) {
      res.status(400).json({ error: "Tin nhắn không hợp lệ." });
      return;
    }

    const safeHistory = sanitizeChatHistory(history);
    const safeKnowledgeBase = typeof knowledgeBase === "string" ? knowledgeBase : "";
    const contents = [...safeHistory, { role: "user", parts: [{ text: message.slice(0, 8000) }] }];

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents,
      config: {
        systemInstruction:
          "Bạn là một trợ lý ảo chuyên gia về Thiết kế và Thi công Gian hàng Triển lãm (Exhibition Booth). Nhiệm vụ của bạn là giải đáp các thắc mắc của người dùng về vật liệu, quy cách thi công, an toàn lao động, và các vấn đề liên quan đến sản xuất booth. Hãy trả lời ngắn gọn, súc tích, chuyên nghiệp và dễ hiểu bằng tiếng Việt.\n\nDưới đây là TÀI LIỆU QUY CÁCH SẢN XUẤT TIÊU CHUẨN của công ty. Hãy dựa vào đây để trả lời càng chính xác càng tốt nếu người dùng hỏi về kiến thức liên quan:\n" +
          safeKnowledgeBase,
      },
    });

    res.json({ text: response.text ?? "" });
  } catch (error: unknown) {
    console.error("Error in /api/gemini/chat:", error);
    const errMsg = error instanceof Error ? error.message : "Không thể gửi tin nhắn. Vui lòng thử lại.";
    res.status(500).json({ error: errMsg });
  }
});

app.post("/api/gemini/generate", async (req: Request, res: Response) => {
  try {
    const {
      renderImagesBase64,
      techDrawingsBase64,
      environment,
      standardMaterials,
      knowledgeBase,
      model3DContext,
      model3DViewsBase64,
    } = req.body ?? {};

    if (!Array.isArray(renderImagesBase64) || renderImagesBase64.length === 0) {
      res.status(400).json({ error: "Cần ít nhất một hình ảnh Render 3D hoặc file 3D." });
      return;
    }

    const safeTechDrawings = Array.isArray(techDrawingsBase64) ? techDrawingsBase64 : [];
    const safeModel3DViews = Array.isArray(model3DViewsBase64) ? model3DViewsBase64 : [];
    const safeEnvironment = environment === "outdoor" ? "outdoor" : "indoor";
    const safeMaterials = Array.isArray(standardMaterials)
      ? standardMaterials.filter((item): item is string => typeof item === "string")
      : [];
    const safeKnowledgeBase = typeof knowledgeBase === "string" ? knowledgeBase : "";
    const safeModel3DContext = typeof model3DContext === "string" ? model3DContext.trim() : "";

    const parts: Array<
      | { inlineData: { data: string; mimeType: string } }
      | { text: string }
    > = [];

    for (const img of renderImagesBase64) {
      const parsed = parseDataUrl(img);
      if (parsed) {
        parts.push({ inlineData: parsed });
      }
    }

    for (const img of safeModel3DViews) {
      const parsed = parseDataUrl(img);
      if (parsed) {
        parts.push({ inlineData: parsed });
      }
    }

    for (const img of safeTechDrawings) {
      const parsed = parseDataUrl(img);
      if (parsed) {
        parts.push({ inlineData: parsed });
      }
    }

    const model3DSection = safeModel3DContext
      ? `
    DỮ LIỆU KÍCH THƯỚC CHUẨN TRÍCH XUẤT TRỰC TIẾP TỪ FILE 3D (.GLB / .GLTF):
    Đây là các thông số đo chính xác tuyệt đối trực tiếp từ hình học 3D của gian hàng (đơn vị milimet).
    """
${safeModel3DContext}
    """
    HƯỚNG DẪN BẮT BUỘC KHI CÓ DỮ LIỆU 3D:
    - ƯU TIÊN TUYỆT ĐỐI sử dụng chính xác số đo (Rộng x Cao x Sâu / W x H x D mm) từ danh sách khối 3D ở trên cho trường "spec" của từng hạng mục tương ứng, không ước lượng sai lệch.
    - Hãy gộp hợp lý các chi tiết nhỏ cùng một hạng mục thi công (ví dụ: 4 thanh nẹp viền sàn gộp chung với Sàn nâng hoặc ghi rõ số lượng quantity, các bóng đèn rọi giống nhau gộp thành 1 hạng mục với quantity tương ứng) để bảng bóc tách gọn gàng, thực tế như xưởng sản xuất.
    - Nếu dữ liệu 3D có cung cấp "Tọa độ trên ảnh Render chính: x=..., y=...", hãy bám sát tọa độ x, y đó để ghim chính xác vị trí các hạng mục trên ảnh Render!
`
      : "";

    const prompt = `
    Bạn là một chuyên gia Thiết kế Booth Sự Kiện và Thi công Triển lãm (Exhibition Design & Production).
    Tôi đang cần bóc tách bản vẽ sản xuất cho một gian hàng triển lãm.
    Môi trường thi công: ${safeEnvironment === "indoor" ? "Trong nhà (Indoor)" : "Ngoài trời (Outdoor)"}.
    
    Hãy phân tích hình ảnh Render 3D (cùng dữ liệu file 3D và bản vẽ kỹ thuật nếu có) để tạo ra một Production Manual chi tiết.
    ${model3DSection}
    KIẾN THỨC NỀN TẢNG (CHUYÊN MÔN SẢN XUẤT):
    Hãy tham khảo Quy cách sản xuất chi tiết dưới đây để quyết định vật liệu, phương pháp thi công, và TÓM TẮT lại thành "Quy cách sản xuất tiêu chuẩn" cho phần \`technicalSpecifications\`. Chỉ liệt kê những hạng mục CÓ XUẤT HIỆN HOẶC LIÊN QUAN chặt chẽ đến gian hàng trong ảnh render, lược bỏ những thứ không cần thiết.
    
    """
${safeKnowledgeBase}
    """
    
    Yêu cầu trả về JSON với cấu trúc sau:
    {
      "annotations": [
        {
          "id": "chuỗi ngẫu nhiên duy nhất",
          "x": số từ 0 đến 100 (tọa độ X trên ảnh render, ví dụ 20 cho 20%),
          "y": số từ 0 đến 100 (tọa độ Y trên ảnh render, ví dụ 50 cho 50%),
          "label": "Tên hạng mục ngắn gọn (VD: Vách logo, Quầy tiếp tân)",
          "description": "Mô tả chi tiết quy cách sản xuất (vật liệu, độ dày, cách ghép nối, sơn phủ...)",
          "material": "Vật liệu đề xuất",
          "spec": "Kích thước Dài x Cao x Sâu (VD: 3000W x 2400H x 500D) trích xuất từ file 3D / bản vẽ hoặc ước lượng",
          "note": "Ghi chú thi công",
          "quantity": 1
        }
      ],
      "technicalSpecifications": "Bản TÓM TẮT các Quy cách sản xuất tiêu chuẩn (từ kiến thức ở trên) ÁP DỤNG TRỰC TIẾP cho các hạng mục có trong bản vẽ của gian hàng này. Hãy soạn thảo như một tài liệu hướng dẫn chuyên nghiệp cho xưởng và vendor thi công.",
      "generalNotes": "Các lưu ý chung về thi công, an toàn, và lắp đặt dựa trên môi trường ${safeEnvironment}."
    }
    
    Lưu ý quan trọng: 
    - Tọa độ x, y nên phân bổ hợp lý trên các hạng mục chính trong ảnh render.
    - LƯU Ý VỀ QUY CÁCH VÀ VẬT LIỆU: Hãy tham chiếu danh sách "Thư viện Vật liệu chuẩn" của người dùng dưới đây để hiểu về phong cách, cách gọi tên và các quy chuẩn thi công mà họ thường sử dụng. Hãy dùng danh sách này làm CƠ SỞ ĐỂ SUY LUẬN và viết ra mô tả quy cách (description) cho linh hoạt, tự nhiên và phù hợp với từng hạng mục cụ thể trong ảnh, KHÔNG CẦN copy y nguyên 100% nếu nó không hoàn toàn khớp với bối cảnh:
      ${safeMaterials.join("\n      - ")}
    - Ưu tiên sử dụng chính xác các thuật ngữ "ván MDF hoàn thiện dán Decal" và "Formex cắt CNC hoàn thiện dán Decal" thay vì dùng các từ như mdf sơn, decal bồi.
    - Vật liệu đề xuất phải phù hợp với môi trường ${safeEnvironment}.
    - RẤT QUAN TRỌNG: Nếu có dữ liệu kích thước từ File 3D hoặc Bản vẽ Kỹ thuật (Technical Drawings) kèm theo, hãy TÌM VÀ ĐỌC HẾT CÁC SỐ ĐO (kích thước) tương ứng với từng hạng mục, điền chính xác hệ số đo (Rộng x Cao x Sâu / WxHxD) vào trường "spec" tương ứng (Ví dụ: 2000W x 1500H). Nếu không có file 3D hay bản vẽ kích thước, hãy tự ước lượng theo ngữ cảnh mô hình.
  `;

    parts.push({ text: prompt });

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: { parts },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            annotations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  label: { type: Type.STRING },
                  description: { type: Type.STRING },
                  material: { type: Type.STRING },
                  spec: { type: Type.STRING },
                  note: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                },
                required: [
                  "id",
                  "x",
                  "y",
                  "label",
                  "description",
                  "material",
                  "spec",
                  "note",
                  "quantity",
                ],
              },
            },
            technicalSpecifications: { type: Type.STRING },
            generalNotes: { type: Type.STRING },
          },
          required: ["annotations", "technicalSpecifications", "generalNotes"],
        },
      },
    });

    let manual: unknown;
    try {
      manual = parseModelJson(response.text);
    } catch (parseErr) {
      console.error("AI trả về JSON lỗi ở /api/gemini/generate:", parseErr, response.text?.slice(0, 500));
      res.status(502).json({ error: "AI trả về dữ liệu không đọc được. Vui lòng bấm tạo lại." });
      return;
    }
    res.json(manual);
  } catch (error: unknown) {
    console.error("Error in /api/gemini/generate:", error);
    const errMsg = error instanceof Error ? error.message : "Không thể tạo manual. Vui lòng thử lại.";
    res.status(500).json({ error: errMsg });
  }
});

/** Các lệnh 3D, dùng chung cho Trợ lý AI trong app và cổng MCP */
const VIEWER_3D_TOOLS = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "tools", "mcp", "tools3d.json"), "utf8")
) as Array<{ type: "function"; name: string; description: string; parameters: Record<string, unknown> }>;

function buildViewer3DSystemInstruction(sceneContext: Record<string, unknown>): string {
  const ctxJson = JSON.stringify(sceneContext);
  return `Bạn là Trợ lý Kỹ sư AI chuyên xử lý mô hình 3D Gian hàng Triển lãm / POSM tích hợp trực tiếp trong trình xem 3D.
Bạn có thể NHÌN THẤY khung hình 3D hiện tại (khi có ảnh đính kèm), ĐỌC toàn bộ danh sách khối Group kèm kích thước chính xác (mm), và THỰC THI TRỰC TIẾP các thao tác trên mô hình 3D thông qua các công cụ (tools) được cấp.

NGUYÊN TẮC BẮT BUỘC:
1. Khi người dùng yêu cầu thực hiện hành động (xoay góc, chọn khối, ẩn/cô lập, đổi tên, gắn quy cách, đo khoảng cách, chụp ảnh, tạo Note 3D, xuất BVKT, mở bản vẽ AutoCAD, đổi đơn vị, đồng bộ BOM...), HÃY GỌI NGAY các công cụ tương ứng (có thể gọi nhiều công cụ cùng lúc trong 1 lượt để xử lý trọn vẹn yêu cầu).
2. Luôn sử dụng chính xác \`groupId\` lấy từ danh sách \`groups\` trong DỮ LIỆU CẢNH 3D bên dưới. Không bao giờ tự bịa ID không tồn tại.
3. Khi gắn quy cách sản xuất (\`assign_production_specs\`), hãy ưu tiên chọn \`presetId\` phù hợp nhất trong \`specPresets\` hoặc điền rõ \`category\`, \`material\`, \`finish\`, \`spec\` theo đúng thuật ngữ xưởng thi công Việt Nam (MDF CNC, Formex CNC, Khung sắt, Mica, Hộp đèn, LED neon, dán decal...).
4. Khi người dùng hỏi phân tích, thống kê kích thước, ước tính diện tích ván (m²) hoặc tư vấn vật liệu mà không yêu cầu thao tác lên 3D, hãy tính toán trực tiếp từ số liệu \`wMm\`, \`hMm\`, \`dMm\` thật trong cảnh 3D và trả lời rõ ràng, ngắn gọn, có số liệu cụ thể bằng tiếng Việt.
5. Nếu chưa có mô hình 3D nào được nạp (\`hasModel: false\`), hãy hướng dẫn ngắn gọn người dùng tải file 3D hoặc bấm "Thử Booth mẫu 3×3m".
6. Trả lời bằng tiếng Việt tự nhiên, súc tích, chuyên nghiệp như một kỹ sư triển khai bản vẽ xưởng thực thụ. Không đề cập tên hàm kỹ thuật hay JSON thô trong câu trả lời cho người dùng.

DỮ LIỆU CẢNH 3D HIỆN TẠI:
${ctxJson}`;
}

app.post("/api/gemini/assistant-3d", async (req: Request, res: Response) => {
  try {
    const { message, history, sceneContext, viewportImageBase64, continuation } = req.body ?? {};

    if (!continuation && (typeof message !== "string" || !message.trim())) {
      res.status(400).json({ error: "Tin nhắn yêu cầu không hợp lệ." });
      return;
    }

    const safeContext =
      sceneContext && typeof sceneContext === "object"
        ? (sceneContext as Record<string, unknown>)
        : { hasModel: false };

    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (h): h is { role: "user" | "model"; text: string } =>
              Boolean(
                h &&
                  (h.role === "user" || h.role === "model") &&
                  typeof h.text === "string" &&
                  h.text.trim()
              )
          )
          .slice(-10)
      : [];

    const parsedImg =
      typeof viewportImageBase64 === "string" ? parseDataUrl(viewportImageBase64) : null;

    const buildUserContentBlocks = (promptText: string) => {
      const blocks: Array<
        | { type: "text"; text: string }
        | { type: "image"; mime_type: string; data: string }
      > = [];
      if (parsedImg) {
        blocks.push({
          type: "image",
          mime_type: parsedImg.mimeType,
          data: parsedImg.data,
        });
      }
      blocks.push({ type: "text", text: promptText });
      return blocks;
    };

    const inputSteps: unknown[] = [];

    for (const h of safeHistory) {
      if (h.role === "user") {
        inputSteps.push({
          type: "user_input",
          content: [{ type: "text", text: h.text }],
        });
      } else {
        inputSteps.push({
          type: "model_output",
          content: [{ type: "text", text: h.text }],
        });
      }
    }

    if (
      continuation &&
      typeof continuation === "object" &&
      Array.isArray(continuation.assistantSteps) &&
      Array.isArray(continuation.functionResults)
    ) {
      const origText =
        typeof continuation.originalMessage === "string" ? continuation.originalMessage : "";
      inputSteps.push({
        type: "user_input",
        content: buildUserContentBlocks(origText),
      });
      inputSteps.push(...continuation.assistantSteps);
      inputSteps.push(...continuation.functionResults);
    } else {
      inputSteps.push({
        type: "user_input",
        content: buildUserContentBlocks(String(message).trim()),
      });
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: inputSteps as Parameters<typeof ai.interactions.create>[0]["input"],
      system_instruction: buildViewer3DSystemInstruction(safeContext),
      tools: VIEWER_3D_TOOLS,
      generation_config: {
        thinking_level: "low",
      },
      store: false,
    });

    const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
    const functionCalls = steps
      .filter(
        (step): step is Extract<(typeof steps)[number], { type: "function_call" }> =>
          step.type === "function_call"
      )
      .map((call) => ({
        id: call.id,
        name: call.name,
        arguments:
          call.arguments && typeof call.arguments === "object"
            ? (call.arguments as Record<string, unknown>)
            : {},
      }));

    res.json({
      reply: interaction.output_text ?? "",
      functionCalls,
      assistantSteps: steps,
    });
  } catch (error: unknown) {
    console.error("Error in /api/gemini/assistant-3d:", error);
    const errMsg =
      error instanceof Error
        ? error.message
        : "Không thể xử lý yêu cầu với Trợ lý AI 3D. Vui lòng thử lại.";
    res.status(500).json({ error: errMsg });
  }
});

mountMcpBridge(app, PORT);

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    if (!fs.existsSync(path.join(distPath, "index.html"))) {
      console.error('Chưa có bản build trong thư mục dist/. Chạy "npm run build" trước khi "npm start".');
      process.exit(1);
    }
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    const shown = HOST === "0.0.0.0" ? "localhost" : HOST;
    console.log(`Server running on http://${shown}:${PORT} (${IS_PROD ? "production" : "dev"}, host ${HOST})`);
  });
}

startServer();
