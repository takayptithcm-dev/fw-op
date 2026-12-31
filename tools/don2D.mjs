// Dọn một lần: chuyển các file của phần 2D đã bỏ sang thư mục sao lưu. Không xoá gì.
// CHAY_APP.bat gọi file này trước khi build. Dọn xong rồi thì lần sau chạy không làm gì nữa.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LUU = path.join(APP, "..", "_backup_2026-12-29", "phan_2D_da_go", "file_2D");
const FILES = [
  "src/components/CanvasRulers.tsx",
  "src/components/DesignStudio.tsx",
  "src/components/PrintPreflightModal.tsx",
  "src/components/QuickPrintCheck.tsx",
  "src/components/studio2d",
  "src/utils/aiPrivateDataParser.ts",
  "src/utils/alignObjects.ts",
  "src/utils/cmykColor.ts",
  "src/utils/craft",
  "src/utils/cutContour.ts",
  "src/utils/cutContourBuilder.ts",
  "src/utils/demoPrintFile.ts",
  "src/utils/features.ts",
  "src/utils/iccColorEngine.ts",
  "src/utils/inkPlates.ts",
  "src/utils/pdfInspector.ts",
  "src/utils/pdfNativeEdit.ts",
  "src/utils/pdfPageRenderer.ts",
  "src/utils/pdfVectorExtractor.ts",
  "src/utils/printAnalysis.worker.ts",
  "src/utils/printAnalysisClient.ts",
  "src/utils/printAnalysisProtocol.ts",
  "src/utils/printClusterDetector.ts",
  "src/utils/printPreflight.ts",
  "src/utils/printTiling.ts",
  "src/utils/printZoom.ts",
  "src/utils/psdAnalyzer.ts",
  "src/utils/psdCompositor.ts",
  "src/utils/psdDescriptor.ts",
  "src/utils/psdEffects.ts",
  "src/utils/psdExportBuilder.ts",
  "src/utils/psdFills.ts",
  "src/utils/psdFlatShapes.ts",
  "src/utils/psdNativeEdit.ts",
  "src/utils/psdPaths.ts",
  "src/utils/quickCheck",
  "src/utils/rasterPrintDecoder.ts",
  "src/utils/rasterRegion.ts",
  "src/utils/spotStroke.ts",
  "src/utils/studio2dEditor.ts",
  "src/utils/unified2dLayers.ts",
  "tests/adobeColorAndLayerParity.test.ts",
  "tests/craftDesign.test.ts",
  "tests/pdfNativeEdit.test.ts",
  "tests/printProduction.test.ts",
  "tests/printZoomAndPsd.test.ts",
  "tests/quickCheck.test.ts",
  "tools/prepareCraft.mjs",
  "public/craft",
  "public/iccs",
  "public/pdfjs",
  "public/wasm"
];

let moved = 0;
let stuck = 0;
for (const f of FILES) {
  const from = path.join(APP, f);
  const to = path.join(LUU, f);
  if (!fs.existsSync(from) || fs.existsSync(to)) continue;
  try {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    moved++;
  } catch {
    stuck++; // File đang bị chương trình khác giữ: để lần mở app sau, app vẫn chạy bình thường
  }
}
if (moved) console.log(`Da chuyen ${moved} muc cua phan 2D sang: ${LUU}`);
if (stuck) console.log(`Con ${stuck} muc dang duoc dung, lan mo app sau se chuyen tiep.`);
