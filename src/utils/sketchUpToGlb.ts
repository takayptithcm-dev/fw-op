// Đọc file SketchUp và đổi sang GLB. Chạy được cả trong luồng nền lẫn trực tiếp.

import type { InstancedNode } from "openskp";
import { LOD_NODE_NAME } from "./instancedProxy";
import { thinHeavyResources } from "./meshThinning";
import { tagSketchUpNames } from "./modelStructure";

/** Trên mức này card đồ hoạ thường không còn xoay mượt; các chi tiết lặp sẽ được giảm lưới. */
const TRIANGLE_BUDGET = 16_000_000;
/** Ảnh dán lớn hơn cỡ này được thu nhỏ khi hiển thị, chỉ với file nặng. */
const HEAVY_TEXTURE_PX = 4096;
const HEAVY_FILE_BYTES = 150 * 1024 * 1024;

export interface SketchUpGlb {
  glb: Uint8Array;
  thinnedParts: number;
  shrunkTextures: number;
  /** Tên hình người mẫu của SketchUp đã bỏ ra */
  scaleFigure: string | null;
  /** Số đèn dựng phối cảnh đã bỏ ra */
  renderLights: number;
}

/**
 * Hình người SketchUp tự đặt vào mỗi file mới để ước lượng tỉ lệ. Để lại thì kích thước tổng bị tính theo người.
 * Tên dễ trùng với tên khối thật nên phải cao cỡ người và gầy mới tính.
 */
const SCALE_FIGURES =
  /^(thomthom|sumele|sree|derrick|chris|steve|nancy|sang|susan|bryce|lisa|laura|stacy|heather|marc|jody|sophie|niraj|sandra|jonathan|tina|tyler|eric|matt|yatri|valeria|katarina|angie|mariana|alex|aidan|monika|ralph)([_ #.-]*\d+)?$/i;

/** Đèn giả của Enscape / V-Ray: chỉ để dựng phối cảnh, không phải vật đem sản xuất */
const RENDER_LIGHTS = /^(enscape\.\w*light|v-?ray[ _.-]*(rectangle|rect|sphere|spot|ies|omni|dome|mesh)?[ _.-]*light)/i;

/** Bỏ các tấm đèn dựng phối cảnh ở mọi cấp. Trả về số đèn đã bỏ. */
export function dropRenderLights(node: InstancedNode): number {
  const kept = node.children.filter((c) => !RENDER_LIGHTS.test(c.definitionName || c.name));
  let dropped = node.children.length - kept.length;
  node.children = kept;
  for (const child of kept) dropped += dropRenderLights(child);
  return dropped;
}

type Box = { min: number[]; max: number[] };

function nodeBox(node: InstancedNode, parent: number[], boxes: Map<string, Box>, out: Box) {
  const m = node.matrix;
  const w = new Array<number>(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) w[c * 4 + r] = parent[r] * m[c * 4] + parent[4 + r] * m[c * 4 + 1] + parent[8 + r] * m[c * 4 + 2] + parent[12 + r] * m[c * 4 + 3];
  const b = node.meshResourceId ? boxes.get(node.meshResourceId) : undefined;
  if (b) {
    for (let k = 0; k < 8; k++) {
      const p = [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]];
      for (let r = 0; r < 3; r++) {
        const v = w[r] * p[0] + w[4 + r] * p[1] + w[8 + r] * p[2] + w[12 + r];
        out.min[r] = Math.min(out.min[r], v);
        out.max[r] = Math.max(out.max[r], v);
      }
    }
  }
  for (const child of node.children) nodeBox(child, w, boxes, out);
}

/** Bỏ hình người mẫu nằm riêng ở ngoài cùng của file. Trả về tên đã bỏ. */
export function dropScaleFigure(
  root: InstancedNode,
  resources: Array<{ id: string; primitives: Array<{ positions: Float32Array }> }>
): string | null {
  const suspects = root.children.filter((n) => SCALE_FIGURES.test(n.definitionName || n.name));
  if (suspects.length === 0 || suspects.length === root.children.length) return null;
  const boxes = new Map<string, Box>();
  for (const res of resources) {
    const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const { positions } of res.primitives) {
      for (let i = 0; i < positions.length; i++) {
        box.min[i % 3] = Math.min(box.min[i % 3], positions[i]);
        box.max[i % 3] = Math.max(box.max[i % 3], positions[i]);
      }
    }
    boxes.set(res.id, box);
  }
  const people = suspects.filter((n) => {
    const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    nodeBox(n, root.matrix, boxes, box);
    const [w, h, d] = box.max.map((v, i) => v - box.min[i]);
    return h > 1.4 && h < 2.1 && Math.max(w, d) < 1.3 && Math.min(w, d) < 0.6;
  });
  if (people.length === 0) return null;
  root.children = root.children.filter((n) => !people.includes(n));
  return people[0].definitionName || people[0].name;
}

/**
 * SketchUp dùng trục V của ảnh từ dưới lên, glTF từ trên xuống. Đổi v -> 1 - v để ảnh dán đứng đúng chiều.
 */
function flipSketchUpUvVertical(uvs: Float32Array | undefined): void {
  if (!uvs) return;
  for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - uvs[i];
}

type SceneTexture = { data: Uint8Array; mimeType: string };

/** Cỡ ảnh PNG đọc thẳng từ đầu file, khỏi phải giải nén. */
function pngSize(data: Uint8Array): [number, number] | null {
  if (data.length < 24 || data[0] !== 0x89 || data[1] !== 0x50) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return [view.getUint32(16), view.getUint32(20)];
}

async function shrinkHugeTextures(textures: SceneTexture[]): Promise<number> {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return 0;
  let shrunk = 0;
  for (const tex of textures) {
    const size = pngSize(tex.data);
    if (!size || Math.max(...size) <= HEAVY_TEXTURE_PX) continue;
    const ratio = HEAVY_TEXTURE_PX / Math.max(...size);
    const width = Math.max(1, Math.round(size[0] * ratio));
    const height = Math.max(1, Math.round(size[1] * ratio));
    try {
      const bitmap = await createImageBitmap(new Blob([tex.data as BlobPart], { type: tex.mimeType }), {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: "high",
        premultiplyAlpha: "none",
      });
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      bitmap.close();
      const blob = await canvas.convertToBlob({ type: "image/png" });
      tex.data = new Uint8Array(await blob.arrayBuffer());
      shrunk++;
    } catch (err) {
      console.warn("Không thu nhỏ được ảnh dán, giữ ảnh gốc:", err);
    }
  }
  return shrunk;
}

export async function sketchUpToGlb(file: Blob): Promise<SketchUpGlb | null> {
  const { buildInstancedScene, toInstancedGLB, buildScene, toGLB } = await import("openskp");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // skipAnnotations: do tools/openSkpPatch.ts thêm vào, bản openskp gốc bỏ qua khoá này
  const options = { includeCurveSets: false, respectEdgeVisibility: true, skipAnnotations: true };

  // Giữ cấu trúc nhóm/component và dùng chung lưới của các bản lặp lại
  const instanced = buildInstancedScene(bytes, options);
  if (instanced.meshResources.length > 0) {
    const renderLights = dropRenderLights(instanced.sceneHierarchy);
    const scaleFigure = dropScaleFigure(instanced.sceneHierarchy, instanced.meshResources);
    tagSketchUpNames(instanced.sceneHierarchy, instanced.layerHidden ?? {});
    const uses = new Map<string, number>();
    const stack = [instanced.sceneHierarchy];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (node.meshResourceId) uses.set(node.meshResourceId, (uses.get(node.meshResourceId) ?? 0) + 1);
      for (const child of node.children) stack.push(child);
    }
    const report = thinHeavyResources(instanced.meshResources, uses, TRIANGLE_BUDGET);
    // Lưới nhẹ đi kèm trong GLB, ghép cặp với lưới gốc; instancedProxy.ts tách ra sau khi nạp
    const pairs: InstancedNode[] = [];
    for (const [id, primitives] of report.display) {
      const original = instanced.meshResources.find((r) => r.id === id)!;
      const lightId = `${id}${LOD_NODE_NAME}`;
      instanced.meshResources.push({ ...original, id: lightId, primitives });
      const holder = (meshResourceId?: string, children: InstancedNode[] = []): InstancedNode => ({
        ...instanced.sceneHierarchy,
        name: LOD_NODE_NAME,
        matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        meshResourceId,
        children,
      });
      pairs.push(holder(undefined, [holder(id), holder(lightId)]));
    }
    instanced.sceneHierarchy.children.push(...pairs);
    const flipped = new Set<Float32Array>();
    for (const res of instanced.meshResources) {
      for (const prim of res.primitives) {
        // Vật liệu không giảm được thì hai lưới dùng chung một mảng
        if (flipped.has(prim.uvs)) continue;
        flipped.add(prim.uvs);
        flipSketchUpUvVertical(prim.uvs);
      }
    }
    const shrunkTextures =
      file.size > HEAVY_FILE_BYTES ? await shrinkHugeTextures(instanced.textures as SceneTexture[]) : 0;
    return {
      glb: toInstancedGLB(instanced, { textures: true }),
      thinnedParts: report.thinnedParts,
      shrunkTextures,
      scaleFigure,
      renderLights,
    };
  }

  // Dự phòng: file chỉ có mặt rời ở gốc, không có component
  const baked = buildScene(bytes, options);
  if (baked.glbPrimitives.length === 0) return null;
  for (const prim of baked.glbPrimitives) flipSketchUpUvVertical(prim.uvs);
  return { glb: toGLB(baked, { textures: true }), thinnedParts: 0, shrunkTextures: 0, scaleFigure: null, renderLights: 0 };
}
