import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { SourceScale } from "./threeUnits";
import { takeDisplayMeshes } from "./instancedProxy";
import { sketchUpToGlb, type SketchUpGlb } from "./sketchUpToGlb";
import { arrangeRhino, keepRootTransform, mergeMaterialSplits, restoreNames, type RhinoData } from "./modelStructure";

/**
 * All primary 3D model extensions supported directly by the browser loader
 * (plus .zip bundles containing a 3D model and its companion .mtl/.bin/textures).
 */
export const SUPPORTED_3D_FORMATS = [
  "skp",
  "glb",
  "gltf",
  "fbx",
  "obj",
  "3dm",
  "dae",
  "kmz",
  "3ds",
  "stl",
  "3mf",
  "ply",
  "usdz",
  "usd",
  "usda",
  "usdc",
  "amf",
  "wrl",
  "vrml",
  "lwo",
  "vtk",
  "vox",
  "zip",
] as const;

export type Loaded3DFormat = Exclude<(typeof SUPPORTED_3D_FORMATS)[number], "zip">;

/**
 * Supported 3D file extensions for `<input type="file" accept={...} />`.
 * Includes all primary 3D CAD/DCC formats, .zip archives, and companion assets (.mtl, .bin, textures).
 */
export const SUPPORTED_3D_ACCEPT =
  ".skp,.spk,.glb,.gltf,.fbx,.obj,.mtl,.3dm,.dae,.kmz,.3ds,.stl,.3mf,.ply,.usdz,.usd,.usda,.usdc,.amf,.wrl,.vrml,.lwo,.vtk,.vox,.zip,.bin,.tga,.dds,.tif,.tiff,.bmp,image/*";

export const SUPPORTED_3D_SHORT_LABEL =
  "SKP · GLB · GLTF · FBX · OBJ · 3DM · DAE · STL · 3MF · USDZ · 3DS · ZIP...";

export const SUPPORTED_3D_FULL_LABEL =
  "SketchUp (.SKP), glTF (.GLB/.GLTF), Autodesk (.FBX/.3DS), Wavefront (.OBJ+.MTL), Rhino (.3DM), Collada (.DAE/.KMZ), CAD/In 3D (.STL/.3MF/.PLY/.AMF), Apple/Pixar (.USDZ/.USD/.USDA/.USDC), VRML (.WRL/.VRML), LightWave (.LWO), VTK (.VTK), MagicaVoxel (.VOX) và gói nén .ZIP";

const MAX_BROWSER_SKP_BYTES = 400 * 1024 * 1024;
const MAX_BROWSER_ZIP_BYTES = 200 * 1024 * 1024; // 200 MB safe browser unzip ceiling

export interface Loaded3DModelResult {
  scene: THREE.Group;
  fileName: string;
  format: Loaded3DFormat;
  suggestedScale: SourceScale;
  /** File không ghi đơn vị và kích thước rơi vào vùng có thể là cm hoặc mm */
  scaleUncertain?: boolean;
  /** Điều người dùng cần biết về cách file đã được mở (vd. file nặng nên đã giảm lưới) */
  notice?: string;
}

const MAIN_3D_EXT_REGEX =
  /\.(skp|spk|glb|gltf|fbx|obj|3dm|dae|kmz|3ds|stl|3mf|ply|usdz|usd|usda|usdc|amf|wrl|vrml|lwo|vtk|vox)$/i;

const ZIP_EXT_REGEX = /\.zip$/i;

export function isSketchUpFileName(name: string): boolean {
  return /\.(skp|spk)$/i.test(name);
}

export function isSupportedMain3DFileName(name: string): boolean {
  return MAIN_3D_EXT_REGEX.test(name) || ZIP_EXT_REGEX.test(name);
}

function getNormalizedFormat(fileName: string): Loaded3DFormat | null {
  const match = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  if (!match) return null;
  const ext = match[1];
  if (ext === "spk") return "skp";
  if ((SUPPORTED_3D_FORMATS as readonly string[]).includes(ext) && ext !== "zip") {
    return ext as Loaded3DFormat;
  }
  return null;
}

/**
 * Ensures any returned Three.js Object3D / Scene / Mesh / Geometry is cleanly wrapped
 * in a THREE.Group, strips imported scene lights & cameras so studio lighting stays calibrated,
 * and fills in missing normals or fallback studio materials for untextured CAD formats.
 */
function normalizeLoadedObjectToGroup(
  rootObj: THREE.Object3D,
  options?: {
    stripLightsAndCameras?: boolean;
    rotateZUpToYUp?: boolean;
    ensureDoubleSideIfUntextured?: boolean;
  }
): THREE.Group {
  if (options?.rotateZUpToYUp) {
    rootObj.rotation.x -= Math.PI / 2;
  }
  const group = keepRootTransform(rootObj);
  restoreNames(group);

  const toRemove: THREE.Object3D[] = [];
  let hasAnyMesh = false;

  group.traverse((child) => {
    if (
      options?.stripLightsAndCameras &&
      ((child as THREE.Light).isLight || (child as THREE.Camera).isCamera)
    ) {
      toRemove.push(child);
      return;
    }

    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      hasAnyMesh = true;
      if (mesh.geometry && !mesh.geometry.attributes.normal) {
        try {
          mesh.geometry.computeVertexNormals();
        } catch {
          // Ignore non-standard geometries
        }
      }
      if (!mesh.material) {
        const hasColors = Boolean(mesh.geometry?.attributes?.color);
        mesh.material = new THREE.MeshStandardMaterial({
          color: hasColors ? 0xffffff : 0xdbe3ee,
          vertexColors: hasColors,
          roughness: 0.55,
          metalness: 0.08,
          side: THREE.DoubleSide,
        });
      } else if (options?.ensureDoubleSideIfUntextured) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((mat) => {
          if (mat && mat.side === THREE.FrontSide) {
            mat.side = THREE.DoubleSide;
          }
        });
      }
    }
  });

  toRemove.forEach((node) => {
    node.parent?.remove(node);
  });

  group.updateMatrixWorld(true);

  if (!hasAnyMesh) {
    throw new Error(
      "File 3D này không chứa bề mặt lưới (mesh/face) nào để hiển thị và đo kích thước."
    );
  }

  return group;
}

/** STL / PLY xuất từ CAD, SketchUp, Blender dùng trục Z hướng lên; app dùng trục Y */
function wrapGeometryToGroup(geometry: THREE.BufferGeometry, fileName: string): THREE.Group {
  geometry.rotateX(-Math.PI / 2);
  if (!geometry.attributes.normal) {
    geometry.computeVertexNormals();
  }
  const hasVertexColors = Boolean(geometry.attributes.color);
  const material = new THREE.MeshStandardMaterial({
    color: hasVertexColors ? 0xffffff : 0xdbe3ee,
    vertexColors: hasVertexColors,
    roughness: 0.52,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = fileName.replace(/\.[^/.]+$/, "") || "Mesh3D";
  const group = new THREE.Group();
  group.name = mesh.name;
  group.add(mesh);
  group.updateMatrixWorld(true);
  return group;
}

function inferSuggestedScale(
  format: Loaded3DFormat,
  group: THREE.Group,
  rhinoUnitHint?: SourceScale
): SourceScale {
  if (rhinoUnitHint) return rhinoUnitHint;
  if (format === "skp" || format === "glb" || format === "gltf") {
    return "m";
  }

  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return "m";
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  // Hai định dạng này ghi rõ đơn vị, lúc mở đã quy hết về mm
  if (format === "3mf" || format === "amf") return "mm";
  if (format === "stl") return maxDim > 40 ? "mm" : "m";

  // Lúc mở đã nhân theo đơn vị ghi trong file nên đang là mét. Dài hơn 200 m tức là file không ghi đơn vị.
  if (["dae", "kmz", "usdz", "usd", "usda", "usdc"].includes(format) && maxDim <= 200) return "m";

  // FBX, OBJ, 3DS, DAE, KMZ, PLY, WRL, LWO, VTK, VOX
  if (maxDim >= 800) return "mm";
  if (maxDim >= 60) return "cm";
  return "m";
}

/** FBX ghi rõ 1 đơn vị = bao nhiêu cm; dùng giá trị đó thay vì đoán theo kích thước */
function applyFbxUnit(scene: THREE.Group): SourceScale | undefined {
  const cmPerUnit = Number(scene.userData?.unitScaleFactor);
  if (!Number.isFinite(cmPerUnit) || cmPerUnit <= 0) return undefined;
  if (Math.abs(cmPerUnit - 1) < 1e-6) return "cm";
  if (Math.abs(cmPerUnit - 0.1) < 1e-6) return "mm";
  if (Math.abs(cmPerUnit - 100) < 1e-4) return "m";
  // inch, feet...: quy về mét
  scene.scale.multiplyScalar(cmPerUnit / 100);
  scene.updateMatrixWorld(true);
  return "m";
}

const MM_PER_3MF_UNIT: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

/** 3MF ghi đơn vị ở thẻ đầu tiên của bản vẽ, nhưng trình nạp bỏ qua. Trả về số mm của một đơn vị. */
async function read3mfUnit(file: File): Promise<number> {
  const { unzipSync, strFromU8 } = await import("three/addons/libs/fflate.module.js");
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (e) => /^3d\/[^/]*\.model$/i.test(e.name) });
  for (const data of Object.values(entries)) {
    const unit = strFromU8(data.subarray(0, 4096)).match(/<model\b[^>]*\bunit\s*=\s*["'](\w+)["']/i);
    if (unit) return MM_PER_3MF_UNIT[unit[1].toLowerCase()] ?? 1;
  }
  return 1;
}

/** 800–3500 đơn vị: có thể là booth 8–35 m theo cm, hoặc vật 0,8–3,5 m theo mm */
function isScaleUncertain(format: Loaded3DFormat, group: THREE.Group): boolean {
  if (!["obj", "3ds", "ply", "wrl", "vrml", "lwo", "vtk"].includes(format)) return false;
  const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  return maxDim >= 800 && maxDim <= 3500;
}

/** Mã đơn vị của Rhino (openNURBS UnitSystem) đổi ra mét */
const METERS_PER_RHINO_UNIT: Record<number, number> = {
  1: 1e-6, 2: 0.001, 3: 0.01, 4: 1, 5: 1000, 7: 0.0000254, 8: 0.0254, 9: 0.3048, 14: 0.1, 15: 10, 19: 0.9144,
};
const RHINO_UNIT_NAMES: [RegExp, number][] = [[/millimeter/, 2], [/centimeter/, 3], [/decimeter/, 14], [/kilometer/, 5], [/^(unitsystem_)?meters?$/, 4], [/^(unitsystem_)?inch(es)?$/, 8], [/^(unitsystem_)?feet$/, 9], [/yard/, 19]];

/** Rhino ghi rõ đơn vị. mm, cm, m giữ nguyên để hiện đúng ở ô "File vẽ theo"; inch, feet... quy về mét. */
function applyRhinoUnit(root: THREE.Object3D): SourceScale | undefined {
  const raw = (root.userData?.settings as { modelUnitSystem?: number | { value?: number; name?: string } } | undefined)?.modelUnitSystem;
  const code =
    typeof raw === "number" ? raw : raw?.value ?? RHINO_UNIT_NAMES.find(([re]) => re.test(String(raw?.name ?? "").toLowerCase()))?.[1];
  if (code === 2) return "mm";
  if (code === 3) return "cm";
  if (code === 4) return "m";
  const meters = code === undefined ? undefined : METERS_PER_RHINO_UNIT[code];
  if (!meters) return undefined;
  root.scale.multiplyScalar(meters);
  return "m";
}

/**
 * Extracts a .zip archive containing a 3D model and its companion assets (.mtl, .bin, textures)
 * directly in the browser using fflate (bundled with Three.js).
 */
async function extractZipToVirtualFiles(zipFile: File): Promise<File[]> {
  if (zipFile.size === 0) {
    throw new Error("File nén .ZIP bị rỗng (0 byte).");
  }
  if (zipFile.size > MAX_BROWSER_ZIP_BYTES) {
    const sizeMb = (zipFile.size / (1024 * 1024)).toFixed(0);
    throw new Error(
      `File .ZIP quá lớn (${sizeMb} MB). Hãy giải nén hoặc giảm dung lượng dưới 200 MB.`
    );
  }

  const { unzipSync } = await import("three/addons/libs/fflate.module.js");
  const buffer = await zipFile.arrayBuffer();
  const entries = unzipSync(new Uint8Array(buffer));
  const extracted: File[] = [];

  for (const [entryPath, data] of Object.entries(entries)) {
    // Skip folders and macOS resource forks
    if (
      !data ||
      data.byteLength === 0 ||
      entryPath.endsWith("/") ||
      entryPath.includes("__MACOSX/") ||
      entryPath.split("/").pop()?.startsWith("._")
    ) {
      continue;
    }

    const baseName = entryPath.split("/").pop() || entryPath;
    const tightBytes = data.slice();
    const virtualFile = new File([tightBytes.buffer], baseName);
    try {
      Object.defineProperty(virtualFile, "webkitRelativePath", {
        value: entryPath,
        configurable: true,
      });
    } catch {
      // Non-critical
    }
    extracted.push(virtualFile);
  }

  return extracted;
}

/**
 * Registers legacy texture loaders (TGA, DDS, TIFF) on a Three.js LoadingManager
 * when companion textures use those extensions.
 */
async function registerExtraTextureHandlers(
  manager: THREE.LoadingManager,
  files: File[]
): Promise<void> {
  const names = files.map((f) => f.name.toLowerCase());
  const tasks: Promise<void>[] = [];

  if (names.some((n) => n.endsWith(".tga"))) {
    tasks.push(
      import("three/addons/loaders/TGALoader.js").then(({ TGALoader }) => {
        manager.addHandler(/\.tga$/i, new TGALoader(manager));
      })
    );
  }
  if (names.some((n) => n.endsWith(".dds"))) {
    tasks.push(
      import("three/addons/loaders/DDSLoader.js").then(({ DDSLoader }) => {
        manager.addHandler(/\.dds$/i, new DDSLoader(manager));
      })
    );
  }
  if (names.some((n) => /\.tiff?$/i.test(n))) {
    tasks.push(
      import("three/addons/loaders/TIFFLoader.js").then(({ TIFFLoader }) => {
        manager.addHandler(/\.tiff?$/i, new TIFFLoader(manager));
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

function buildBlobLoadingManager(files: File[]): {
  manager: THREE.LoadingManager;
  fileMap: Map<string, string>;
  revokeAll: () => void;
} {
  const blobUrls: string[] = [];
  const fileMap = new Map<string, string>();
  const manager = new THREE.LoadingManager();

  for (const f of files) {
    const url = URL.createObjectURL(f);
    blobUrls.push(url);
    const lowerName = f.name.toLowerCase();
    fileMap.set(lowerName, url);
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
    if (rel) {
      const normalizedRel = rel.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
      fileMap.set(normalizedRel, url);
    }
  }

  const own = new Set(blobUrls);
  manager.setURLModifier((url) => {
    if (own.has(url) || url.startsWith("data:")) return url;
    // File chính nằm ở địa chỉ blob nên trình nạp ghép tên file .bin, ảnh dán vào sau địa chỉ đó
    let clean = url.split("?")[0].replace(/^blob:[a-z]+:\/\/[^/]*\//i, "");
    try {
      clean = decodeURIComponent(clean);
    } catch {
      // Keep original if malformed URI sequence
    }
    clean = clean.replace(/\\/g, "/").replace(/^\.\//, "");
    const lowerClean = clean.toLowerCase();
    const byFull = fileMap.get(lowerClean);
    if (byFull) return byFull;

    // Also match suffix path inside nested folders (e.g. textures/wood.jpg)
    for (const [k, v] of fileMap.entries()) {
      if (k.endsWith(`/${lowerClean}`) || lowerClean.endsWith(`/${k}`)) {
        return v;
      }
    }

    const base = lowerClean.split("/").pop() ?? "";
    return fileMap.get(base) ?? url;
  });

  return {
    manager,
    fileMap,
    revokeAll: () => {
      blobUrls.forEach((u) => URL.revokeObjectURL(u));
    },
  };
}

/**
 * Parses a binary GLB buffer into a Three.js scene group via GLTFLoader.
 */
async function parseGlbBytesToScene(glbBytes: Uint8Array): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  loader.setDRACOLoader(dracoLoader);
  loader.setMeshoptDecoder(MeshoptDecoder);

  // Copy into a tight ArrayBuffer so byteOffset is always 0
  const buffer = (
    glbBytes.byteLength === glbBytes.buffer.byteLength ? glbBytes : glbBytes.slice()
  ).buffer as ArrayBuffer;

  try {
    const gltf = await loader.parseAsync(buffer, "");
    restoreNames(gltf.scene);
    mergeMaterialSplits(gltf.scene, gltf.parser.associations);
    return gltf.scene;
  } finally {
    dracoLoader.dispose();
  }
}

/**
 * Mở một file 3D luôn cần đọc hai lần: một lần để tính số liệu và chụp ảnh, một lần cho màn hình 3D.
 * Giữ kết quả lần đầu cho lần sau, dùng xong thì bỏ ngay để trả bộ nhớ.
 */
let lastSketchUp: { file: File; result: SketchUpGlb } | null = null;

/** Chạy bộ đọc SketchUp ở luồng nền; tạo luồng mới mỗi lần để trả lại bộ nhớ ngay khi xong. */
function readSketchUpInBackground(file: File): Promise<SketchUpGlb | null> {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./sketchUp.worker.ts", import.meta.url), { type: "module" });
  } catch (err) {
    console.warn("Không tạo được luồng nền, đọc SketchUp trực tiếp:", err);
    return sketchUpToGlb(file);
  }
  return new Promise<SketchUpGlb | null>((resolve, reject) => {
    worker.onmessage = (
      e: MessageEvent<{ ok: true; result: SketchUpGlb | null } | { ok: false; message: string }>
    ) => {
      if (e.data.ok === true) resolve(e.data.result);
      else reject(new Error(e.data.message));
    };
    // Trình duyệt dừng hẳn luồng khi hết bộ nhớ, nên lỗi không kèm nội dung cũng tính là hết bộ nhớ.
    worker.onerror = (e) => reject(new Error(e.message || "out of memory"));
    worker.postMessage(file);
  }).finally(() => worker.terminate());
}

/**
 * Converts a SketchUp (.skp / .spk) binary file into a Three.js scene group
 * in metres (glTF Y-up) using openskp (supports SketchUp 2013-2020 MFC and 2021+ VFF).
 */
async function loadSketchUpFile(file: File): Promise<{ scene: THREE.Group; notice?: string }> {
  if (file.size === 0) {
    throw new Error("File SketchUp bị rỗng (0 byte).");
  }

  if (file.size > MAX_BROWSER_SKP_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(0);
    throw new Error(
      `File SketchUp quá lớn (${sizeMb} MB) so với bộ nhớ trình duyệt. Hãy Purge Unused trong SketchUp để giảm dung lượng dưới ${MAX_BROWSER_SKP_BYTES / 1024 / 1024} MB hoặc xuất sang .GLB.`
    );
  }

  let converted: SketchUpGlb | null;
  try {
    if (lastSketchUp?.file === file) {
      converted = lastSketchUp.result;
      lastSketchUp = null;
    } else {
      lastSketchUp = null;
      converted = await readSketchUpInBackground(file);
      if (converted) lastSketchUp = { file, result: converted };
    }
  } catch (err) {
    console.error("OpenSKP parse error:", err);
    const detail = err instanceof Error ? err.message : "";
    if (/memory|allocation|heap|rangeerror|array length/i.test(detail)) {
      throw new Error(
        "File SketchUp quá nặng đối với bộ nhớ trình duyệt. Hãy đóng bớt tab khác rồi thử lại, xóa đối tượng thừa (Purge Unused) hoặc xuất sang .GLB."
      );
    }
    throw new Error(
      "Không thể đọc file SketchUp này. Hãy kiểm tra file .SKP còn nguyên vẹn (hỗ trợ SketchUp 2013–2025+) hoặc lưu lại phiên bản SketchUp chuẩn."
    );
  }

  if (!converted || converted.glb.byteLength === 0) {
    throw new Error(
      "File SketchUp không có bề mặt 3D (face) nào đang hiển thị để đọc kích thước."
    );
  }

  const notes: string[] = [];
  if (converted.thinnedParts > 0) {
    notes.push(`hiển thị nhẹ ${converted.thinnedParts} chi tiết lặp nhiều lần (đo và xuất file vẫn dùng hình gốc)`);
  }
  if (converted.shrunkTextures > 0) notes.push(`thu nhỏ ${converted.shrunkTextures} ảnh dán khi hiển thị`);
  const scene = await parseGlbBytesToScene(converted.glb);
  takeDisplayMeshes(scene);
  scene.userData.trueStructure = true;
  const heavy = notes.length > 0 ? `File nặng, đã ${notes.join(" và ")}` : null;
  const extras = [
    converted.scaleFigure ? `hình người mẫu "${converted.scaleFigure}"` : null,
    converted.renderLights > 0 ? `${converted.renderLights} đèn dựng phối cảnh` : null,
  ].filter(Boolean);
  const figure = extras.length > 0 ? `Không tính ${extras.join(" và ")} vào mô hình` : null;
  return { scene, notice: [heavy, figure].filter(Boolean).join(". ") || undefined };
}

/**
 * Loads any supported 3D file (or .zip archive containing a 3D file + companion textures/.mtl/.bin)
 * into a normalized Three.js Group ready for measurement, inspection, drawing and BOM extraction.
 */
export async function load3DModelFromFiles(files: File[]): Promise<Loaded3DModelResult> {
  const result = await loadMain3DFile(files);
  return { ...result, scaleUncertain: isScaleUncertain(result.format, result.scene) };
}

async function loadMain3DFile(files: File[]): Promise<Loaded3DModelResult> {
  if (!files || files.length === 0) {
    throw new Error("Vui lòng chọn ít nhất một file 3D.");
  }

  // If user dropped/selected a .zip archive and no top-level 3D file, unpack in browser first
  let workingFiles = files;
  const directMain = files.find((f) => MAIN_3D_EXT_REGEX.test(f.name));
  if (!directMain) {
    const zipFile = files.find((f) => ZIP_EXT_REGEX.test(f.name));
    if (zipFile) {
      const unpacked = await extractZipToVirtualFiles(zipFile);
      if (unpacked.length === 0) {
        throw new Error("File .ZIP không chứa tệp hợp lệ nào bên trong.");
      }
      workingFiles = [...unpacked, ...files.filter((f) => f !== zipFile)];
    }
  }

  // Pick main 3D file (prefer primary scene formats if multiple 3D files appear inside a bundle)
  const mainFile = workingFiles.find((f) => MAIN_3D_EXT_REGEX.test(f.name));
  if (!mainFile) {
    throw new Error(
      `Định dạng chưa được hỗ trợ. Vui lòng chọn file: ${SUPPORTED_3D_SHORT_LABEL}`
    );
  }

  const format = getNormalizedFormat(mainFile.name);
  if (!format) {
    throw new Error(
      `Định dạng file "${mainFile.name}" chưa được hỗ trợ. Hỗ trợ: ${SUPPORTED_3D_SHORT_LABEL}`
    );
  }

  if (mainFile.size === 0) {
    throw new Error(`File "${mainFile.name}" bị rỗng (0 byte).`);
  }

  // 1. SketchUp (.skp / .spk)
  if (format === "skp") {
    const { scene, notice } = await loadSketchUpFile(mainFile);
    return {
      scene,
      notice,
      fileName: mainFile.name,
      format: "skp",
      suggestedScale: "m",
    };
  }

  const { manager, fileMap, revokeAll } = buildBlobLoadingManager(workingFiles);
  const mainUrl = fileMap.get(mainFile.name.toLowerCase())!;

  try {
    await registerExtraTextureHandlers(manager, workingFiles);

    // 2. glTF / GLB (with DRACO + Meshopt compression)
    if (format === "glb" || format === "gltf") {
      const dracoLoader = new DRACOLoader();
      try {
        const loader = new GLTFLoader(manager);
        loader.setDRACOLoader(dracoLoader);
        loader.setMeshoptDecoder(MeshoptDecoder);
        const gltf = await loader.loadAsync(mainUrl);
        restoreNames(gltf.scene);
        mergeMaterialSplits(gltf.scene, gltf.parser.associations);
        return {
          scene: gltf.scene,
          fileName: mainFile.name,
          format,
          suggestedScale: "m",
        };
      } finally {
        dracoLoader.dispose();
      }
    }

    // 3. Autodesk FBX (.fbx)
    if (format === "fbx") {
      const { FBXLoader } = await import("three/addons/loaders/FBXLoader.js");
      const loader = new FBXLoader(manager);
      const rawGroup = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(rawGroup, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: applyFbxUnit(scene) ?? inferSuggestedScale(format, scene),
      };
    }

    // 4. Wavefront OBJ (.obj + optional companion .mtl & textures)
    if (format === "obj") {
      const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
      const objLoader = new OBJLoader(manager);

      const baseStem = mainFile.name.replace(/\.obj$/i, "").toLowerCase();
      const mtlFile =
        workingFiles.find((f) => f.name.toLowerCase() === `${baseStem}.mtl`) ||
        workingFiles.find((f) => /\.mtl$/i.test(f.name));

      if (mtlFile) {
        try {
          const { MTLLoader } = await import("three/addons/loaders/MTLLoader.js");
          const mtlLoader = new MTLLoader(manager);
          const mtlUrl = fileMap.get(mtlFile.name.toLowerCase())!;
          const materials = await mtlLoader.loadAsync(mtlUrl);
          materials.preload();
          objLoader.setMaterials(materials);
        } catch (mtlErr) {
          console.warn("MTL companion load failed, continuing with default OBJ material:", mtlErr);
        }
      }

      const rawGroup = await objLoader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(rawGroup, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 5. Rhinoceros 3D (.3dm)
    if (format === "3dm") {
      const { Rhino3dmLoader } = await import("three/addons/loaders/3DMLoader.js");
      const loader = new Rhino3dmLoader(manager);
      // Bộ giải mã đặt sẵn trong public/ để mở được .3dm khi không có mạng
      loader.setLibraryPath("/rhino3dm/");
      try {
        const build = loader as unknown as { _createGeometry(data: RhinoData): THREE.Object3D };
        const flat = build._createGeometry.bind(loader);
        build._createGeometry = (data) => {
          const root = flat(data);
          arrangeRhino(root, data);
          return root;
        };
        const rawObj = await loader.loadAsync(mainUrl);
        const unitHint = applyRhinoUnit(rawObj);
        const scene = normalizeLoadedObjectToGroup(rawObj, {
          stripLightsAndCameras: true,
          rotateZUpToYUp: true,
          ensureDoubleSideIfUntextured: true,
        });
        return {
          scene,
          fileName: mainFile.name,
          format,
          suggestedScale: inferSuggestedScale(format, scene, unitHint),
        };
      } finally {
        loader.dispose();
      }
    }

    // 6. COLLADA (.dae)
    if (format === "dae") {
      const { ColladaLoader } = await import("three/addons/loaders/ColladaLoader.js");
      const loader = new ColladaLoader(manager);
      const collada = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(collada.scene, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 7. Google Earth / SketchUp KMZ (.kmz)
    if (format === "kmz") {
      const { KMZLoader } = await import("three/addons/loaders/KMZLoader.js");
      const loader = new KMZLoader(manager);
      const kmz = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(kmz.scene, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 8. Autodesk 3ds Max Legacy (.3ds)
    if (format === "3ds") {
      const { TDSLoader } = await import("three/addons/loaders/TDSLoader.js");
      const loader = new TDSLoader(manager);
      const rawGroup = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(rawGroup, {
        stripLightsAndCameras: true,
        rotateZUpToYUp: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 9. STL (.stl)
    if (format === "stl") {
      const { STLLoader } = await import("three/addons/loaders/STLLoader.js");
      const loader = new STLLoader(manager);
      const geometry = await loader.loadAsync(mainUrl);
      const scene = wrapGeometryToGroup(geometry, mainFile.name);
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 10. 3MF (.3mf)
    if (format === "3mf") {
      const { ThreeMFLoader } = await import("three/addons/loaders/3MFLoader.js");
      const loader = new ThreeMFLoader(manager);
      const rawGroup = await loader.loadAsync(mainUrl);
      rawGroup.scale.multiplyScalar(await read3mfUnit(mainFile));
      const scene = normalizeLoadedObjectToGroup(rawGroup, {
        stripLightsAndCameras: true,
        rotateZUpToYUp: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 11. PLY (.ply)
    if (format === "ply") {
      const { PLYLoader } = await import("three/addons/loaders/PLYLoader.js");
      const loader = new PLYLoader(manager);
      const geometry = await loader.loadAsync(mainUrl);
      const scene = wrapGeometryToGroup(geometry, mainFile.name);
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 12. Pixar / Apple USD (.usdz / .usd / .usda / .usdc)
    if (format === "usdz" || format === "usd" || format === "usda" || format === "usdc") {
      const { USDLoader } = await import("three/addons/loaders/USDLoader.js");
      const loader = new USDLoader(manager);
      const rawGroup = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(rawGroup, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 13. AMF (.amf)
    if (format === "amf") {
      const { AMFLoader } = await import("three/addons/loaders/AMFLoader.js");
      const loader = new AMFLoader(manager);
      const rawGroup = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(rawGroup, {
        stripLightsAndCameras: true,
        rotateZUpToYUp: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 14. VRML (.wrl / .vrml)
    if (format === "wrl" || format === "vrml") {
      const { VRMLLoader } = await import("three/addons/loaders/VRMLLoader.js");
      const loader = new VRMLLoader(manager);
      const rawScene = await loader.loadAsync(mainUrl);
      const scene = normalizeLoadedObjectToGroup(rawScene, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 15. LightWave (.lwo)
    if (format === "lwo") {
      const { LWOLoader } = await import("three/addons/loaders/LWOLoader.js");
      const loader = new LWOLoader(manager);
      const lwo = await loader.loadAsync(mainUrl);
      const container = new THREE.Group();
      container.name = mainFile.name.replace(/\.[^/.]+$/, "");
      lwo.meshes.forEach((m) => container.add(m));
      const scene = normalizeLoadedObjectToGroup(container, {
        stripLightsAndCameras: true,
        ensureDoubleSideIfUntextured: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 16. VTK (.vtk)
    if (format === "vtk") {
      const { VTKLoader } = await import("three/addons/loaders/VTKLoader.js");
      const loader = new VTKLoader(manager);
      const geometry = await loader.loadAsync(mainUrl);
      const scene = wrapGeometryToGroup(geometry, mainFile.name);
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    // 17. MagicaVoxel (.vox)
    if (format === "vox") {
      const { VOXLoader, buildMesh } = await import("three/addons/loaders/VOXLoader.js");
      const loader = new VOXLoader(manager);
      const vox = await loader.loadAsync(mainUrl);
      let rawRoot: THREE.Object3D = vox.scene;
      if (!rawRoot || rawRoot.children.length === 0) {
        const fallbackGroup = new THREE.Group();
        vox.chunks.forEach((chunk, idx) => {
          const m = buildMesh(chunk);
          m.name = `Voxel_${idx + 1}`;
          fallbackGroup.add(m);
        });
        rawRoot = fallbackGroup;
      }
      const scene = normalizeLoadedObjectToGroup(rawRoot, {
        stripLightsAndCameras: true,
      });
      return {
        scene,
        fileName: mainFile.name,
        format,
        suggestedScale: inferSuggestedScale(format, scene),
      };
    }

    throw new Error(`Định dạng file "${mainFile.name}" chưa được hỗ trợ.`);
  } catch (err) {
    console.error(`3D load error (${format}):`, err);
    if (err instanceof Error && err.message && /file|định dạng|rỗng|lớn|lưới/i.test(err.message)) {
      throw err;
    }
    if (format === "3dm") {
      throw new Error(
        "Không thể đọc file Rhino (.3DM). Hãy kiểm tra file còn nguyên vẹn và có chứa đối tượng mesh/surface (đối tượng surface cần được shade và lưu trong Rhino)."
      );
    }
    if (format === "gltf") {
      throw new Error(
        "Không thể đọc file .GLTF này. Hãy chọn kèm file .bin và ảnh texture (hoặc nén chung thành 1 file .ZIP / xuất sang .GLB)."
      );
    }
    if (format === "obj") {
      throw new Error(
        "Không thể đọc file .OBJ này. Hãy đảm bảo file hợp lệ (có thể chọn kèm .MTL và ảnh texture hoặc nén chung vào 1 file .ZIP)."
      );
    }
    throw new Error(
      `Không thể đọc file .${format.toUpperCase()} này. Hãy kiểm tra file còn nguyên vẹn hoặc xuất sang định dạng chuẩn (.GLB / .FBX / .OBJ / .SKP).`
    );
  } finally {
    revokeAll();
  }
}
