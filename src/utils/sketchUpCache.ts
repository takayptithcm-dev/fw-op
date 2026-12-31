// Lưu kết quả đọc file SketchUp nặng ngay trên máy (kho riêng của trình duyệt), để mở lại cùng file không phải đọc từ đầu.
// Chỉ chạy trong luồng nền. Mọi lỗi (hết chỗ, trình duyệt không hỗ trợ, tab khác đang giữ file) đều coi như chưa có đệm.

import type { SketchUpGlb } from "./sketchUpToGlb";

/** Tăng số này khi cách đổi SketchUp sang GLB thay đổi, bản đệm cũ sẽ bị bỏ */
const VERSION = 5;
const FOLDER = "skp";
/** File đọc nhanh thì không cần đệm */
const MIN_BYTES = 30 * 1024 * 1024;
const MAX_FILES = 4;
const MAX_TOTAL = 1200 * 1024 * 1024;
const HEADER = 4096;

interface SyncHandle {
  read(buffer: Uint8Array, options?: { at: number }): number;
  write(buffer: Uint8Array, options?: { at: number }): number;
  truncate(size: number): void;
  getSize(): number;
  flush(): void;
  close(): void;
}
type SyncFile = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncHandle> };
type Folder = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };

async function folder(): Promise<Folder> {
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle(FOLDER, { create: true })) as Folder;
}

async function keyOf(file: File): Promise<string> {
  // Kèm một ít dữ liệu ở đầu, giữa và cuối, phòng khi file bị ghi đè mà giữ nguyên giờ sửa
  const part = 64 * 1024;
  const mid = Math.floor(file.size / 2);
  const sample = await new Blob([
    `${VERSION}|${file.name}|${file.size}|${file.lastModified}|`,
    file.slice(0, part), file.slice(mid, mid + part), file.slice(-part),
  ]).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", sample));
  return Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function readCached(file: File): Promise<SketchUpGlb | null> {
  if (file.size < MIN_BYTES) return null;
  try {
    const handle = (await (await folder()).getFileHandle(await keyOf(file))) as SyncFile;
    const sync = await handle.createSyncAccessHandle();
    try {
      const head = new Uint8Array(HEADER);
      sync.read(head, { at: 0 });
      const text = new TextDecoder().decode(head).replace(/\0+$/, "");
      if (!text) return null;
      const { bytes, ...info } = JSON.parse(text) as Omit<SketchUpGlb, "glb"> & { bytes: number };
      if (sync.getSize() !== HEADER + bytes) return null;
      const glb = new Uint8Array(bytes);
      if (sync.read(glb, { at: HEADER }) !== bytes) return null;
      return { ...info, glb };
    } finally {
      sync.close();
    }
  } catch {
    return null;
  }
}

export async function writeCached(file: File, result: SketchUpGlb): Promise<void> {
  const { glb, ...info } = result;
  if (file.size < MIN_BYTES || glb.byteLength > MAX_TOTAL / 2) return;
  try {
    const dir = await folder();
    const name = await keyOf(file);
    await makeRoom(dir, name, glb.byteLength);
    const handle = (await dir.getFileHandle(name, { create: true })) as SyncFile;
    const sync = await handle.createSyncAccessHandle();
    try {
      sync.truncate(0);
      sync.write(glb, { at: HEADER });
      // Phần đầu ghi sau cùng: đang ghi dở mà tắt máy thì bản này không được dùng
      sync.write(new TextEncoder().encode(JSON.stringify({ ...info, bytes: glb.byteLength })), { at: 0 });
      sync.flush();
    } catch (err) {
      sync.truncate(0);
      throw err;
    } finally {
      sync.close();
    }
  } catch (err) {
    console.info("Không lưu đệm được file SketchUp:", err);
  }
}

/** Giữ lại vài bản mới nhất trong giới hạn dung lượng */
async function makeRoom(dir: Folder, keep: string, incoming: number) {
  const files: Array<{ name: string; size: number; at: number }> = [];
  for await (const entry of dir.values()) {
    if (entry.kind !== "file" || entry.name === keep) continue;
    const f = await (entry as FileSystemFileHandle).getFile();
    files.push({ name: f.name, size: f.size, at: f.lastModified });
  }
  files.sort((a, b) => b.at - a.at);
  let total = incoming;
  for (const [i, f] of files.entries()) {
    total += f.size;
    if (i >= MAX_FILES - 1 || total > MAX_TOTAL) await dir.removeEntry(f.name).catch(() => undefined);
  }
}
