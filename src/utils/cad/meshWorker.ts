import type { TriangleSource } from "../cncGeometry";
import { MAX_TRIANGLES, tooHeavy } from "./project";

/** Một hạng mục được chọn trên mô hình, kèm nguồn mặt lưới tính bằng mm */
export interface PartSource {
  id: string;
  name: string;
  sources: TriangleSource[];
  spec?: string;
}
/** Hạng mục gửi sang luồng phụ: `meshes` là vị trí trong danh sách khối dùng chung */
export type SentPart = Omit<PartSource, "sources"> & { meshes: number[] };
export const openPart =
  (meshes: Float64Array[]) =>
  ({ meshes: at, ...part }: SentPart): PartSource => ({ ...part, sources: at.map((i) => () => meshes[i]) });

export type ToWorker<Load, Options> =
  | { type: "load"; meshes: Float64Array[]; load: Load }
  | { type: "build"; options: Options };
export type FromWorker<Result> =
  | { type: "progress"; done: number; total: number; name: string }
  | { type: "ready"; result: Result }
  | { type: "error"; message: string };

export type Progress = (done: number, total: number, name: string) => void;
export interface Run<Result> {
  onProgress: Progress;
  onReady: (result: Result) => void;
  onError: (message: string) => void;
}

/** Phía luồng phụ: nhận mô hình một lần, rồi dựng lại mỗi khi thiết lập đổi */
export function serveBuilds<Load, Options, Result>(
  open: (load: Load, meshes: Float64Array[]) => (options: Options, progress: Progress) => Result | Promise<Result>
) {
  const post = (m: FromWorker<Result>) => (self as unknown as Worker).postMessage(m);
  let build: ReturnType<typeof open> | null = null;
  self.onmessage = async ({ data }: MessageEvent<ToWorker<Load, Options>>) => {
    try {
      if (data.type === "load") build = open(data.load, data.meshes);
      else if (build) post({ type: "ready", result: await build(data.options, (done, total, name) => post({ type: "progress", done, total, name })) });
    } catch (e) {
      post({ type: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };
}

/**
 * Phía màn hình: dựng ở luồng phụ để màn hình không đứng khi mô hình nặng.
 * Đang dựng dở mà đổi thiết lập hoặc bấm Dừng thì bỏ hẳn luồng cũ, lần sau mở luồng mới.
 */
export class MeshWorker<Load, Options, Result> {
  private worker: Worker | null = null;
  private busy = false;
  constructor(
    private readonly create: () => Worker,
    /** Gói hạng mục để gửi; một khối dùng ở nhiều chỗ chỉ gửi một lần */
    private readonly pack: (send: (part: PartSource) => SentPart) => Load
  ) {}

  build(options: Options, run: Run<Result>) {
    if (this.busy) this.stop();
    try {
      this.worker ??= this.open();
    } catch (e) {
      run.onError(e instanceof Error ? e.message : String(e));
      return;
    }
    this.busy = true;
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker<Result>>) => {
      if (data.type === "progress") run.onProgress(data.done, data.total, data.name);
      else {
        this.busy = false;
        if (data.type === "ready") run.onReady(data.result);
        else run.onError(data.message);
      }
    };
    this.worker.onerror = () => {
      this.stop();
      run.onError("Máy không đủ bộ nhớ để vẽ phần đã chọn. Hãy chọn ít hạng mục hơn rồi thử lại.");
    };
    this.worker.postMessage({ type: "build", options } satisfies ToWorker<Load, Options>);
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.busy = false;
  }

  private open(): Worker {
    const at = new Map<TriangleSource, number>();
    const meshes: Float64Array[] = [];
    let triangles = 0;
    const load = this.pack(({ sources, ...part }) => ({
      ...part,
      meshes: sources.map((read) => {
        let i = at.get(read);
        if (i === undefined) {
          const t = read();
          triangles += t.length / 9;
          if (triangles > MAX_TRIANGLES) throw tooHeavy();
          at.set(read, (i = meshes.push(t) - 1));
        }
        return i;
      }),
    }));
    const worker = this.create();
    worker.postMessage({ type: "load", meshes, load } satisfies ToWorker<Load, Options>, meshes.map((m) => m.buffer));
    return worker;
  }
}
