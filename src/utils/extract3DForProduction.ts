import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  RawSize3D,
  SourceScale,
  convertSceneValue,
} from "./threeUnits";
import { createContactShadowTexture, createDemoBoothModel } from "./demoBoothModel";
import { attachInstancedProxy } from "./instancedProxy";
import { load3DModelFromFiles } from "./load3DModel";

export interface Extracted3DPart {
  name: string;
  rawSize: RawSize3D;
  rawMinY: number;
  screenX: number; // 0-100% projected on hero render
  screenY: number; // 0-100% projected on hero render
  materialHint: string;
}

export interface Extracted3DProductionData {
  fileName: string;
  kind: "demo" | "files";
  files?: File[];
  suggestedScale: SourceScale;
  overallRawSize: RawSize3D;
  parts: Extracted3DPart[];
  previewImages: {
    hero: string;
    front: string;
    top: string;
  };
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((mat) => {
        for (const value of Object.values(mat)) {
          if (value && typeof value === "object" && (value as THREE.Texture).isTexture) {
            (value as THREE.Texture).dispose();
          }
        }
        mat.dispose();
      });
    }
  });
}

function describeMaterial(mat: THREE.Material | THREE.Material[]): string {
  const m = Array.isArray(mat) ? mat[0] : mat;
  if (!m) return "";
  const hints: string[] = [];
  if (m.name && m.name.trim()) hints.push(m.name.trim());
  if ("metalness" in m && typeof (m as THREE.MeshStandardMaterial).metalness === "number") {
    const std = m as THREE.MeshStandardMaterial;
    if (std.metalness >= 0.6) hints.push("kim loại");
    if ("transmission" in m && (m as THREE.MeshPhysicalMaterial).transmission > 0.3) {
      hints.push("kính/mica trong");
    } else if (std.transparent && std.opacity < 0.85) {
      hints.push("trong suốt/mica");
    }
    if (std.emissiveIntensity > 0.15 && std.emissive && std.emissive.getHex() !== 0) {
      hints.push("phát sáng/LED");
    }
    if (std.map) hints.push("có họa tiết/in ấn");
  }
  return hints.join(", ");
}

function formatMeshName(mesh: THREE.Mesh, index: number): string {
  const raw = (mesh.name || mesh.parent?.name || "").trim();
  if (!raw || raw === "Scene" || raw === "RootNode" || raw === "ROOT") {
    return `Khối #${index + 1}`;
  }
  return raw.replace(/_/g, " ");
}

/**
 * Loads a SketchUp (.SKP), GLB/GLTF file (or built-in demo booth) in an offscreen WebGLRenderer,
 * extracts exact 3D bounding box dimensions for the booth & every mesh part,
 * projects part coordinates onto the hero perspective view, and captures 3 clean views.
 */
export async function extract3DForProduction(
  source: { kind: "demo" } | { kind: "files"; files: File[] }
): Promise<Extracted3DProductionData> {
  const isSoftwareGl = detectSoftwareWebGL();
  const width = 1280;
  const height = 800;

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf1f5f9);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const pmremTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = pmremTexture;
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 500);

  const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0xdbe2ea, 0.9);
  hemiLight.position.set(0, 20, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.45);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.width = 1024;
  keyLight.shadow.mapSize.height = 1024;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xe0ecff, 0.55);
  scene.add(rimLight);

  const shadowTex = createContactShadowTexture();
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  scene.add(contactShadow);

  let modelObj: THREE.Object3D | null = null;
  let detachProxy: (() => void) | null = null;
  let fileName = "Booth_Mau_3x3m.glb";
  let suggestedScale: SourceScale = "m";

  try {
    if (source.kind === "demo") {
      modelObj = createDemoBoothModel(isSoftwareGl, renderer.capabilities.getMaxAnisotropy());
      fileName = "Booth Mẫu 3×3m (Demo)";
      suggestedScale = "m";
    } else {
      const loaded = await load3DModelFromFiles(source.files);
      fileName = loaded.fileName;
      modelObj = loaded.scene;
      suggestedScale = loaded.suggestedScale;
    }

    modelObj.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(modelObj);
    if (rawBox.isEmpty()) {
      throw new Error("File 3D không chứa khối hình học hợp lệ.");
    }

    const rawCenter = rawBox.getCenter(new THREE.Vector3());
    modelObj.position.x -= rawCenter.x;
    modelObj.position.z -= rawCenter.z;
    modelObj.position.y -= rawBox.min.y;
    scene.add(modelObj);
    modelObj.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(modelObj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.1);

    modelObj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
      }
    });

    // Configure lighting, contact shadow & camera clipping for any model scale (m, cm, or mm)
    camera.near = Math.max(maxDim * 0.002, 0.005);
    camera.far = Math.max(maxDim * 80, 200);
    camera.updateProjectionMatrix();

    const shadowExtent = Math.max(size.x, size.z) * 1.45;
    contactShadow.scale.set(shadowExtent, shadowExtent, 1);
    contactShadow.position.set(center.x, -0.002 * maxDim, center.z);

    keyLight.position.set(maxDim * 1.4, maxDim * 2.2, maxDim * 1.6);
    const d = maxDim * 1.3;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.camera.near = maxDim * 0.1;
    keyLight.shadow.camera.far = maxDim * 8;
    keyLight.shadow.camera.updateProjectionMatrix();

    rimLight.position.set(-maxDim * 1.5, maxDim * 1.2, -maxDim * 1.6);

    const dist = maxDim * 1.65;

    detachProxy = attachInstancedProxy(scene, modelObj);

    // 1. Hero 3D Perspective Render
    camera.position.set(
      center.x + dist * 0.72,
      center.y + dist * 0.48,
      center.z + dist * 0.88
    );
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    renderer.render(scene, camera);
    const heroImg = renderer.domElement.toDataURL("image/jpeg", 0.9);

    // Project each mesh's center onto the Hero render so AI gets accurate pin coordinates
    const extractedParts: Extracted3DPart[] = [];
    const projVec = new THREE.Vector3();

    modelObj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        const mBox = new THREE.Box3().setFromObject(mesh);
        if (mBox.isEmpty()) return;
        const mSize = mBox.getSize(new THREE.Vector3());
        const mCenter = mBox.getCenter(new THREE.Vector3());

        // Ignore microscopic helper meshes (< 0.5% of maxDim on all axes)
        if (
          mSize.x < maxDim * 0.005 &&
          mSize.y < maxDim * 0.005 &&
          mSize.z < maxDim * 0.005
        ) {
          return;
        }

        projVec.copy(mCenter).project(camera);
        const sx = Math.min(95, Math.max(5, Math.round(((projVec.x + 1) * 0.5) * 100)));
        const sy = Math.min(95, Math.max(5, Math.round(((-projVec.y + 1) * 0.5) * 100)));

        extractedParts.push({
          name: formatMeshName(mesh, extractedParts.length),
          rawSize: { x: mSize.x, y: mSize.y, z: mSize.z },
          rawMinY: Math.max(0, mBox.min.y),
          screenX: sx,
          screenY: sy,
          materialHint: describeMaterial(mesh.material),
        });
      }
    });

    // 2. Front Elevation View
    camera.position.set(center.x, center.y + dist * 0.08, center.z + dist * 1.05);
    camera.lookAt(center);
    renderer.render(scene, camera);
    const frontImg = renderer.domElement.toDataURL("image/jpeg", 0.85);

    // 3. Top-Angled Back/Side Overview
    camera.position.set(
      center.x - dist * 0.65,
      center.y + dist * 0.95,
      center.z + dist * 0.55
    );
    camera.lookAt(center);
    renderer.render(scene, camera);
    const topImg = renderer.domElement.toDataURL("image/jpeg", 0.85);

    return {
      fileName,
      kind: source.kind,
      files: source.kind === "files" ? source.files : undefined,
      suggestedScale,
      overallRawSize: { x: size.x, y: size.y, z: size.z },
      parts: extractedParts,
      previewImages: {
        hero: heroImg,
        front: frontImg,
        top: topImg,
      },
    };
  } finally {
    detachProxy?.();
    if (modelObj) {
      scene.remove(modelObj);
      disposeTree(modelObj);
    }
    disposeTree(contactShadow);
    pmremTexture.dispose();
    renderer.dispose();
  }
}

/**
 * Formats extracted 3D geometry & exact millimeter dimensions into a structured text brief
 * for Gemini so the Production Manual uses 100% accurate sizes from the 3D file.
 */
export function build3DDimensionContextText(
  data: Extracted3DProductionData,
  sourceScale: SourceScale,
  usingHeroAsPrimaryRender: boolean
): string {
  const toMm = (val: number) => Math.round(convertSceneValue(val, sourceScale, "mm"));
  const ow = toMm(data.overallRawSize.x);
  const oh = toMm(data.overallRawSize.y);
  const od = toMm(data.overallRawSize.z);

  // Limit to top 60 largest parts by bounding volume if model has huge mesh count
  const sortedParts = [...data.parts]
    .sort((a, b) => {
      const volA = (a.rawSize.x + 0.01) * (a.rawSize.y + 0.01) * (a.rawSize.z + 0.01);
      const volB = (b.rawSize.x + 0.01) * (b.rawSize.y + 0.01) * (b.rawSize.z + 0.01);
      return volB - volA;
    })
    .slice(0, 60);

  const lines: string[] = [
    `Tên file 3D: ${data.fileName}`,
    `Kích thước tổng thể gian hàng (đo chuẩn từ file 3D): ${ow}W x ${oh}H x ${od}D mm`,
    `Tổng số khối hình học phát hiện: ${data.parts.length}`,
    `Danh sách chi tiết từng khối và kích thước chính xác (mm):`,
  ];

  sortedParts.forEach((p, idx) => {
    const pw = toMm(p.rawSize.x);
    const ph = toMm(p.rawSize.y);
    const pd = toMm(p.rawSize.z);
    const elev = toMm(p.rawMinY);
    const matInfo = p.materialHint ? ` | Gợi ý chất liệu 3D: ${p.materialHint}` : "";
    const posInfo = usingHeroAsPrimaryRender
      ? ` | Tọa độ trên ảnh Render chính: x=${p.screenX}%, y=${p.screenY}%`
      : "";
    lines.push(
      `  ${idx + 1}. "${p.name}": ${pw}W x ${ph}H x ${pd}D mm (cao độ đáy: ${elev} mm)${matInfo}${posInfo}`
    );
  });

  return lines.join("\n");
}
