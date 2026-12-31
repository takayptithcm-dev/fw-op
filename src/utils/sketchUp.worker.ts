// Luồng nền đọc SketchUp: file lớn mất gần một phút, chạy ở đây để màn hình không bị đứng.
import { readCached, writeCached } from "./sketchUpCache";
import { sketchUpToGlb } from "./sketchUpToGlb";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<File>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = async (e) => {
  try {
    let result = await readCached(e.data);
    if (!result) {
      result = await sketchUpToGlb(e.data);
      if (result) await writeCached(e.data, result);
    }
    scope.postMessage({ ok: true, result }, result ? [result.glb.buffer] : []);
  } catch (err) {
    scope.postMessage({ ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
