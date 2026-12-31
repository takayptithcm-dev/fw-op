// Danh sách file gần đây (IndexedDB). Trên Chrome/Edge lưu kèm FileSystemFileHandle
// để mở lại file chỉ bằng một cú bấm (trình duyệt sẽ hỏi quyền đọc lại nếu cần).

export type RecentKind = "3d";

export interface RecentFile {
  id: string;
  name: string;
  kind: RecentKind;
  size: number;
  openedAt: number;
  thumb?: string;
  /** Mô tả ngắn: "23 khối · 3000 × 2500 × 3000 mm" */
  meta?: string;
  handle?: FileSystemFileHandle;
}

const DB_NAME = "boctach-studio";
const STORE = "recent";
const MAX = 24;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const req = fn(store);
    t.oncomplete = () => resolve(req ? (req as IDBRequest<T>).result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export async function listRecentFiles(): Promise<RecentFile[]> {
  try {
    const all = (await tx<RecentFile[]>("readonly", (s) => s.getAll() as IDBRequest<RecentFile[]>)) || [];
    // Danh sách cũ có thể còn file 2D từ trước khi bỏ phần 2D
    return all.filter((r) => r.kind === "3d").sort((a, b) => b.openedAt - a.openedAt);
  } catch {
    return [];
  }
}

function recentId(kind: RecentKind, name: string, size: number) {
  return `${kind}:${name}:${size}`;
}

export async function addRecentFile(entry: Omit<RecentFile, "id" | "openedAt"> & { openedAt?: number }) {
  try {
    const id = recentId(entry.kind, entry.name, entry.size);
    const prev = (await tx<RecentFile>("readonly", (s) => s.get(id) as IDBRequest<RecentFile>)) || null;
    const record: RecentFile = {
      ...prev,
      ...entry,
      thumb: entry.thumb ?? prev?.thumb,
      meta: entry.meta ?? prev?.meta,
      handle: entry.handle ?? prev?.handle,
      id,
      openedAt: entry.openedAt ?? Date.now(),
    };
    await tx("readwrite", (s) => {
      s.put(record);
    });
    const all = await listRecentFiles();
    if (all.length > MAX) {
      const stale = all.slice(MAX);
      await tx("readwrite", (s) => {
        stale.forEach((r) => s.delete(r.id));
      });
    }
  } catch (err) {
    console.warn("Không lưu được file gần đây:", err);
  }
}

export async function updateRecentDetails(kind: RecentKind, name: string, size: number, patch: Pick<RecentFile, "thumb" | "meta">) {
  try {
    const id = recentId(kind, name, size);
    const prev = await tx<RecentFile>("readonly", (s) => s.get(id) as IDBRequest<RecentFile>);
    if (!prev) return;
    await tx("readwrite", (s) => {
      s.put({ ...prev, ...patch });
    });
  } catch {
    /* bỏ qua */
  }
}

export async function removeRecentFile(id: string) {
  try {
    await tx("readwrite", (s) => {
      s.delete(id);
    });
  } catch {
    /* bỏ qua */
  }
}

export async function clearRecentFiles() {
  try {
    await tx("readwrite", (s) => {
      s.clear();
    });
  } catch {
    /* bỏ qua */
  }
}

/** Mở lại file từ handle đã lưu. Trả null nếu không còn quyền / file đã bị xoá. */
export async function reopenRecentFile(rec: RecentFile): Promise<File | null> {
  const h = rec.handle as
    | (FileSystemFileHandle & {
        queryPermission?: (o: { mode: "read" }) => Promise<PermissionState>;
        requestPermission?: (o: { mode: "read" }) => Promise<PermissionState>;
      })
    | undefined;
  if (!h) return null;
  try {
    let perm = (await h.queryPermission?.({ mode: "read" })) ?? "granted";
    if (perm !== "granted") perm = (await h.requestPermission?.({ mode: "read" })) ?? "denied";
    if (perm !== "granted") return null;
    return await h.getFile();
  } catch {
    return null;
  }
}

export const supportsFilePicker = typeof window !== "undefined" && "showOpenFilePicker" in window;

/** Mở hộp thoại chọn file kèm handle (Chrome/Edge). Trả null nếu không hỗ trợ / bị huỷ. */
export async function pickFileWithHandle(
  accept: string,
  description: string,
  multiple = false
): Promise<Array<{ file: File; handle: FileSystemFileHandle }> | null> {
  if (!supportsFilePicker) return null;
  const exts = accept
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("."));
  try {
    const picker = (window as unknown as {
      showOpenFilePicker: (o: unknown) => Promise<FileSystemFileHandle[]>;
    }).showOpenFilePicker;
    const handles = await picker({
      multiple,
      excludeAcceptAllOption: false,
      types: [{ description, accept: { "application/octet-stream": exts } }],
    });
    return Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
  } catch (err) {
    if ((err as DOMException)?.name === "AbortError") return [];
    return null;
  }
}

/** Lấy handle từ dữ liệu kéo thả (Chrome/Edge). Phải gọi đồng bộ trong onDrop. */
export function handlesFromDrop(dt: DataTransfer): Promise<Array<FileSystemFileHandle | null>> {
  const items = Array.from(dt.items || []).filter((it) => it.kind === "file");
  return Promise.all(
    items.map((it) => {
      const fn = (it as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> })
        .getAsFileSystemHandle;
      if (!fn) return Promise.resolve(null);
      return fn
        .call(it)
        .then((h) => (h && h.kind === "file" ? (h as FileSystemFileHandle) : null))
        .catch(() => null);
    })
  );
}

export function timeAgoVi(ts: number): string {
  const diff = Date.now() - ts;
  const m = Math.round(diff / 60000);
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} ngày trước`;
  return new Date(ts).toLocaleDateString("vi-VN");
}

/** Thu nhỏ ảnh dataURL thành thumbnail JPEG nhẹ để lưu IndexedDB */
export function makeThumb(dataUrl: string, maxEdge = 320): Promise<string | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d");
      if (!ctx) return resolve(undefined);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = () => resolve(undefined);
    img.src = dataUrl;
  });
}
