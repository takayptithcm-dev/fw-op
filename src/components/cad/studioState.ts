import { useCallback, useEffect, useMemo, useState } from "react";
import regularFont from "../../assets/fonts/barlow-semi-condensed-400.ttf?url";
import boldFont from "../../assets/fonts/barlow-semi-condensed-600.ttf?url";
import type { MeshWorker } from "../../utils/cad/meshWorker";
import type { DimHead, Sheet, TitleInfo } from "../../utils/cad/sheet";

// ---- Nhớ lại thiết lập ----

const STORE = "fwop_cad_drawing";
export function readStore(): Record<string, Record<string, unknown> | undefined> {
  try {
    const data = JSON.parse(localStorage.getItem(STORE) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}
function patchStore(key: string, value: object) {
  try {
    const old = readStore();
    localStorage.setItem(STORE, JSON.stringify({ ...old, [key]: { ...old[key], ...value } }));
  } catch {
    // Trình duyệt không cho lưu thì chỉ mất phần nhớ lại
  }
}

/** Thiết lập được nhớ lại cho lần sau; `valid` loại giá trị lạ từ bản cũ */
export function useStored<T extends object>(key: string, initial: T, valid: (v: T) => boolean) {
  const [value, setValue] = useState<T>(() => {
    const v = { ...initial, ...(readStore()[key] as Partial<T> | undefined) };
    return valid(v) ? v : initial;
  });
  useEffect(() => patchStore(key, value), [key, value]);
  const set = <K extends keyof T>(k: K, v: T[K]) => setValue((s) => ({ ...s, [k]: v }));
  return [value, set] as const;
}

const today = () => {
  const d = new Date();
  return [d.getDate(), d.getMonth() + 1].map((v) => String(v).padStart(2, "0")).join("/") + `/${d.getFullYear()}`;
};
/** Chữ trong khung tên. Tên xưởng giống nhau ở mọi công trình nên được nhớ lại cho lần sau */
export function useTitle(project: string, prefix: string) {
  const [title, setTitle] = useState<TitleInfo>(() => {
    const company = readStore().title?.company;
    return { company: typeof company === "string" ? company : "", project, client: "", date: today(), prefix, notes: "" };
  });
  const { company } = title;
  useEffect(() => patchStore("title", { company }), [company]);
  return [title, setTitle] as const;
}

// ---- Dựng ở luồng phụ ----

export type Work =
  | { state: "working"; done: number; total: number; name: string }
  | { state: "ready" }
  | { state: "stopped" }
  | { state: "error"; message: string };

/** Dựng lại mỗi khi `options` đổi; kết quả cũ vẫn hiện cho tới khi có kết quả mới */
export function useBuild<Load, Options, Result>(create: () => MeshWorker<Load, Options, Result>, options: Options) {
  const [client] = useState(create);
  const [result, setResult] = useState<Result | null>(null);
  const [work, setWork] = useState<Work>({ state: "working", done: 0, total: 1, name: "" });
  const [round, setRound] = useState(0);
  useEffect(() => () => client.stop(), [client]);
  useEffect(() => {
    setWork({ state: "working", done: 0, total: 1, name: "" });
    client.build(options, {
      onProgress: (done, total, name) => setWork({ state: "working", done, total, name }),
      onReady: (value) => {
        setResult(value);
        setWork({ state: "ready" });
      },
      onError: (message) => {
        setResult(null);
        setWork({ state: "error", message });
      },
    });
  }, [client, options, round]);
  const stop = useCallback(() => {
    client.stop();
    setWork({ state: "stopped" });
  }, [client]);
  const retry = useCallback(() => setRound((r) => r + 1), []);
  return { work, result, stop, retry };
}

// ---- Tải file ----

export type Notice = { text: string; bad: boolean };

export function useDownload() {
  const [saving, setSaving] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (!notice || notice.bad) return;
    const t = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [notice]);
  /** `make` tạo và tải file, trả về lời báo */
  const save = async (kind: string, make: () => string | Promise<string>) => {
    setSaving(kind);
    setNotice(null);
    // Cho nút kịp đổi sang "đang tạo" trước khi luồng chính bận
    await new Promise((done) => setTimeout(done, 30));
    try {
      setNotice({ text: await make(), bad: false });
    } catch (e) {
      setNotice({ text: `Chưa tạo được file: ${e instanceof Error ? e.message : String(e)}. Hãy thử lại.`, bad: true });
    } finally {
      setSaving("");
    }
  };
  return useMemo(() => ({ saving, notice, save }), [saving, notice]);
}

/** Phần đầu của tên file, bỏ ký tự lạ. Windows không mở được file có đường dẫn quá dài nên phải ngắn */
export const fileBase = (name: string, fallback: string) =>
  name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60).replace(/^_+|_+$/g, "") || fallback;

const base64Of = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Không tải được phông chữ của bản vẽ");
  const bytes = new Uint8Array(await res.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export async function downloadPdf(sheets: Sheet[], head: DimHead, fileName: string) {
  const [{ sheetsToPdf }, regular, bold] = await Promise.all([import("../../utils/cad/pdf"), base64Of(regularFont), base64Of(boldFont)]);
  sheetsToPdf(sheets, head, { regular, bold }).save(fileName);
}
