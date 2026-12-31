import * as THREE from "three";

/**
 * Generates a soft radial contact shadow texture on an HTML5 2D canvas (zero external assets).
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const half = size / 2;
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
    gradient.addColorStop(0, "rgba(15, 23, 42, 0.34)");
    gradient.addColorStop(0.55, "rgba(15, 23, 42, 0.14)");
    gradient.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createWoodFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    ctx.fillStyle = "#dfd7cb";
    ctx.fillRect(0, 0, 512, 512);

    // Subtle oak plank seams and fine grain
    const plankCount = 8;
    const plankH = 512 / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const y = i * plankH;
      const shade = i % 2 === 0 ? "#dbd2c4" : "#e3dcd0";
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, 512, plankH - 2);

      // Subtle grain lines
      ctx.strokeStyle = "rgba(120, 102, 82, 0.08)";
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        ctx.moveTo(0, y + 6 + g * 9);
        ctx.lineTo(512, y + 8 + g * 9);
        ctx.stroke();
      }

      // Seam line
      ctx.fillStyle = "rgba(92, 78, 64, 0.22)";
      ctx.fillRect(0, y + plankH - 1.5, 512, 1.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createSignageTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Deep architectural blue gradient
    const grad = ctx.createLinearGradient(0, 0, 1024, 320);
    grad.addColorStop(0, "#1d4ed8");
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 320);

    // Subtle geometric accent bar
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(64, 72, 12, 176);

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 72px system-ui, -apple-system, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("BOOTH STUDIO 3D", 108, 136);

    ctx.fillStyle = "#bae6fd";
    ctx.font = "500 30px system-ui, -apple-system, sans-serif";
    ctx.fillText("EXHIBITION PAVILION  ·  3000 × 2800 × 3000 MM", 108, 212);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a realistic multi-part 3m × 2.8m × 3m exhibition booth in glTF standard meters (1 unit = 1m).
 * Every part is clearly named in Vietnamese so users can immediately test part inspection and 2-point measuring.
 */
export function createDemoBoothModel(
  isSoftwareGl: boolean,
  maxAnisotropy: number
): THREE.Group {
  const root = new THREE.Group();
  root.name = "Booth_Mau_3x3m";

  const floorTex = createWoodFloorTexture(maxAnisotropy);
  const signTex = createSignageTexture(maxAnisotropy);

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.72,
    metalness: 0.04,
  });

  const aluminumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.24,
    metalness: 0.88,
  });

  const matteWhiteMdfMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.68,
    metalness: 0.02,
  });

  const navyLaminateMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a8a,
    roughness: 0.42,
    metalness: 0.12,
  });

  const accentSlateMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.52,
    metalness: 0.15,
  });

  const countertopMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.16,
    metalness: 0.05,
    clearcoat: 0.65,
    clearcoatRoughness: 0.15,
  });

  const lightBoxMat = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.28,
    metalness: 0.05,
    emissive: new THREE.Color(0x1e40af),
    emissiveIntensity: 0.22,
  });

  const acrylicGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe0f2fe,
    roughness: 0.08,
    metalness: 0.0,
    transmission: isSoftwareGl ? 0 : 0.88,
    transparent: true,
    opacity: isSoftwareGl ? 0.32 : 1,
    ior: 1.49,
    thickness: 0.02,
    depthWrite: false,
  });

  const spotlightEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: new THREE.Color(0xfef3c7),
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const addPartTo = (
    parent: THREE.Object3D,
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    pos: [number, number, number],
    castShadow = true,
    receiveShadow = true
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    return mesh;
  };

  const makeGroup = (name: string) => {
    const grp = new THREE.Group();
    grp.name = name;
    root.add(grp);
    return grp;
  };

  // Group 1: Raised Floor Platform + 4 Aluminum Perimeter Trims (3.0m W × 0.10m H × 3.0m D)
  const floorGroup = makeGroup("Sàn nâng MDF 3000×3000 (kèm nẹp nhôm)");
  addPartTo(floorGroup, "Sàn nâng MDF 3000×3000", new THREE.BoxGeometry(2.96, 0.1, 2.96), floorMat, [0, 0.05, 0], false, true);
  addPartTo(floorGroup, "Nẹp nhôm viền sàn (Trước)", new THREE.BoxGeometry(3.0, 0.1, 0.02), aluminumMat, [0, 0.05, 1.49]);
  addPartTo(floorGroup, "Nẹp nhôm viền sàn (Sau)", new THREE.BoxGeometry(3.0, 0.1, 0.02), aluminumMat, [0, 0.05, -1.49]);
  addPartTo(floorGroup, "Nẹp nhôm viền sàn (Trái)", new THREE.BoxGeometry(0.02, 0.1, 2.96), aluminumMat, [-1.49, 0.05, 0]);
  addPartTo(floorGroup, "Nẹp nhôm viền sàn (Phải)", new THREE.BoxGeometry(0.02, 0.1, 2.96), aluminumMat, [1.49, 0.05, 0]);

  // Group 2: Main Backdrop Wall + Logo Lightbox + LED 55"
  const backdropGroup = makeGroup("Cụm Vách Backdrop Chính");
  addPartTo(backdropGroup, "Vách Backdrop Chính", new THREE.BoxGeometry(3.0, 2.7, 0.24), matteWhiteMdfMat, [0, 1.45, -1.38]);
  addPartTo(backdropGroup, "Hộp Đèn Logo 3D", new THREE.BoxGeometry(1.8, 0.56, 0.08), lightBoxMat, [0.12, 2.12, -1.22]);
  addPartTo(backdropGroup, "Màn Hình LED 55 inch", new THREE.BoxGeometry(1.24, 0.72, 0.06), accentSlateMat, [0.12, 1.32, -1.23]);

  // Group 3: Side Arch Column + Overhead Fascia & Roof Rib
  const archGroup = makeGroup("Hệ Cột Trái & Đà Mái (Arch)");
  addPartTo(archGroup, "Vách Cột Trái (Arch)", new THREE.BoxGeometry(0.26, 2.7, 2.4), navyLaminateMat, [-1.37, 1.45, -0.06]);
  addPartTo(archGroup, "Thanh Đà Mái (Header Fascia)", new THREE.BoxGeometry(3.0, 0.32, 0.36), navyLaminateMat, [0, 2.64, 0.96]);
  addPartTo(archGroup, "Thanh Giằng Mái Phải", new THREE.BoxGeometry(0.22, 0.26, 2.14), accentSlateMat, [1.39, 2.67, -0.22]);

  // Group 4: Reception Counter (Body + Countertop + Front Logo Panel)
  const counterGroup = makeGroup("Quầy Tiếp Tân");
  addPartTo(counterGroup, "Quầy Tiếp Tân (Thân MDF)", new THREE.BoxGeometry(1.36, 0.96, 0.54), navyLaminateMat, [0.58, 0.58, 0.88]);
  addPartTo(counterGroup, "Mặt Bàn Quầy Tiếp Tân", new THREE.BoxGeometry(1.44, 0.04, 0.62), countertopMat, [0.58, 1.08, 0.88]);
  addPartTo(counterGroup, "Mặt Trang Trí Trước Quầy", new THREE.BoxGeometry(0.9, 0.44, 0.03), matteWhiteMdfMat, [0.58, 0.64, 1.165]);

  // Group 5: Tall Display Podium + Acrylic Vitrine Box
  const tallPodiumGroup = makeGroup("Bục Trưng Bày Cao (kèm hộp mica)");
  addPartTo(tallPodiumGroup, "Bục Trưng Bày Cao", new THREE.BoxGeometry(0.55, 1.0, 0.55), matteWhiteMdfMat, [-0.82, 0.6, -0.35]);
  const vitrine = addPartTo(
    tallPodiumGroup,
    "Hộp Kính Mica Trưng Bày",
    new THREE.BoxGeometry(0.5, 0.45, 0.5),
    acrylicGlassMat,
    [-0.82, 1.325, -0.35],
    false,
    false
  );
  vitrine.renderOrder = 2;

  // Group 6: Low Display Podium
  const lowPodiumGroup = makeGroup("Bục Trưng Bày Thấp");
  addPartTo(lowPodiumGroup, "Bục Trưng Bày Thấp", new THREE.BoxGeometry(0.55, 0.72, 0.55), matteWhiteMdfMat, [-0.82, 0.46, 0.45]);

  // Group 7: Track Spotlights along Overhead Fascia (3 units)
  const lightingGroup = makeGroup("Cụm Đèn Rọi Ray (3 bóng)");
  const spotXs = [-0.8, 0.0, 0.8];
  spotXs.forEach((sx, idx) => {
    const spotGroup = new THREE.Group();
    spotGroup.name = `Đèn Rọi Ray #${idx + 1}`;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.14, 16), aluminumMat);
    body.name = `Đèn Rọi Ray #${idx + 1}`;
    body.rotation.x = Math.PI / 5;
    body.castShadow = true;
    spotGroup.add(body);

    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.015, 16), spotlightEmissiveMat);
    lens.name = `Đèn Rọi Ray #${idx + 1} (Bóng)`;
    lens.position.set(0, -0.058, -0.042);
    lens.rotation.x = Math.PI / 5;
    spotGroup.add(lens);

    spotGroup.position.set(sx, 2.41, 0.86);
    lightingGroup.add(spotGroup);
  });

  return root;
}
