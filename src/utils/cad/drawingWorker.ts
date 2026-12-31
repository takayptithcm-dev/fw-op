import { buildDrawingSet, type DrawingOptions } from "./layout";
import { openPart, serveBuilds, type SentPart } from "./meshWorker";
import type { Sheet } from "./sheet";

export interface DrawingLoad {
  overall: SentPart[];
  overallTitle: string;
  details: SentPart[];
}

serveBuilds<DrawingLoad, DrawingOptions, Sheet[]>(({ overall, overallTitle, details }, meshes) => {
  const open = openPart(meshes);
  const request = { overall: overall.map(open), overallTitle, details: details.map(open) };
  return (options, progress) => buildDrawingSet(request, options, progress);
});
