import type { DrawingLoad } from "./drawingWorker";
import type { DrawingOptions, DrawingRequest } from "./layout";
import { MeshWorker } from "./meshWorker";
import type { Sheet } from "./sheet";

export const drawingClient = (request: DrawingRequest) =>
  new MeshWorker<DrawingLoad, DrawingOptions, Sheet[]>(
    () => new Worker(new URL("./drawingWorker.ts", import.meta.url), { type: "module" }),
    (send) => ({ overall: request.overall.map(send), overallTitle: request.overallTitle, details: request.details.map(send) })
  );
