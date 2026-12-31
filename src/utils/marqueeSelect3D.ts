import * as THREE from "three";

export type MarqueeSelectMode = "window" | "crossing";

export interface MarqueeSelectOptions {
  camera: THREE.PerspectiveCamera;
  meshes: THREE.Mesh[];
  raycaster: THREE.Raycaster;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  viewportWidth: number;
  viewportHeight: number;
  mode: MarqueeSelectMode;
}

// Reusable math helpers to avoid allocations
const _projScreenMat = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _worldBox = new THREE.Box3();
const _localBox = new THREE.Box3();
const _vWorld = new THREE.Vector3();
const _vView = new THREE.Vector3();
const _vNdc = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _instMat = new THREE.Matrix4();
const _worldInstMat = new THREE.Matrix4();
const _rayNdc = new THREE.Vector2();

const _boxCorners: THREE.Vector3[] = Array.from({ length: 8 }, () => new THREE.Vector3());

/**
 * Liang-Barsky 2D line-segment vs axis-aligned rectangle intersection test.
 */
function segmentIntersectsRect2D(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;

  const p0 = -dx;
  const q0 = x0 - minX;
  const p1 = dx;
  const q1 = maxX - x0;
  const p2 = -dy;
  const q2 = y0 - minY;
  const p3 = dy;
  const q3 = maxY - y0;

  const ps = [p0, p1, p2, p3];
  const qs = [q0, q1, q2, q3];

  for (let i = 0; i < 4; i++) {
    const p = ps[i];
    const q = qs[i];
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function populateBoxCorners(box: THREE.Box3) {
  const { min, max } = box;
  _boxCorners[0].set(min.x, min.y, min.z);
  _boxCorners[1].set(min.x, min.y, max.z);
  _boxCorners[2].set(min.x, max.y, min.z);
  _boxCorners[3].set(min.x, max.y, max.z);
  _boxCorners[4].set(max.x, min.y, min.z);
  _boxCorners[5].set(max.x, min.y, max.z);
  _boxCorners[6].set(max.x, max.y, min.z);
  _boxCorners[7].set(max.x, max.y, max.z);
}

function projectWorldPointToNdc(
  worldPoint: THREE.Vector3,
  camera: THREE.PerspectiveCamera,
  outNdc: THREE.Vector3
): boolean {
  _vView.copy(worldPoint).applyMatrix4(camera.matrixWorldInverse);
  if (_vView.z >= -camera.near) {
    return false; // behind or clipped by near plane
  }
  outNdc.copy(worldPoint).project(camera);
  return outNdc.z >= -1 && outNdc.z <= 1;
}

function isPointInNdcRect(
  ndc: THREE.Vector3,
  ndcMinX: number,
  ndcMaxX: number,
  ndcMinY: number,
  ndcMaxY: number
): boolean {
  return (
    ndc.x >= ndcMinX &&
    ndc.x <= ndcMaxX &&
    ndc.y >= ndcMinY &&
    ndc.y <= ndcMaxY
  );
}

/**
 * CAD-style 3D marquee (box) selection:
 * - "window" (Left -> Right): selects meshes strictly enclosed inside the rectangle.
 * - "crossing" (Right -> Left): selects meshes touching, overlapping, or crossed by the rectangle.
 */
export function selectMeshesInMarquee({
  camera,
  meshes,
  raycaster,
  minX,
  maxX,
  minY,
  maxY,
  viewportWidth,
  viewportHeight,
  mode,
}: MarqueeSelectOptions): THREE.Mesh[] {
  if (viewportWidth <= 0 || viewportHeight <= 0 || meshes.length === 0) {
    return [];
  }

  const ndcMinX = (minX / viewportWidth) * 2 - 1;
  const ndcMaxX = (maxX / viewportWidth) * 2 - 1;
  const ndcMaxY = -(minY / viewportHeight) * 2 + 1;
  const ndcMinY = -(maxY / viewportHeight) * 2 + 1;

  camera.updateMatrixWorld();
  _projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_projScreenMat);

  const selected: THREE.Mesh[] = [];
  const selectedSet = new Set<string>();
  const raycastCandidates: THREE.Mesh[] = [];

  for (const mesh of meshes) {
    if (!mesh.visible || !mesh.geometry) continue;

    mesh.updateWorldMatrix(true, false);
    _worldBox.setFromObject(mesh);
    if (_worldBox.isEmpty() || !_frustum.intersectsBox(_worldBox)) {
      continue;
    }

    // Fast 2D screen-space AABB rejection when all 8 world-box corners are in front of camera
    populateBoxCorners(_worldBox);
    let crossesNear = false;
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinY = Infinity;
    let bMaxY = -Infinity;

    for (let i = 0; i < 8; i++) {
      _vView.copy(_boxCorners[i]).applyMatrix4(camera.matrixWorldInverse);
      if (_vView.z >= -camera.near) {
        crossesNear = true;
        break;
      }
      _vNdc.copy(_boxCorners[i]).project(camera);
      if (_vNdc.x < bMinX) bMinX = _vNdc.x;
      if (_vNdc.x > bMaxX) bMaxX = _vNdc.x;
      if (_vNdc.y < bMinY) bMinY = _vNdc.y;
      if (_vNdc.y > bMaxY) bMaxY = _vNdc.y;
    }

    if (!crossesNear) {
      const overlaps =
        bMaxX >= ndcMinX &&
        bMinX <= ndcMaxX &&
        bMaxY >= ndcMinY &&
        bMinY <= ndcMaxY;
      if (!overlaps) continue;

      // Fast accept for Window mode: entire world AABB projects strictly inside the marquee
      if (
        mode === "window" &&
        bMinX >= ndcMinX &&
        bMaxX <= ndcMaxX &&
        bMinY >= ndcMinY &&
        bMaxY <= ndcMaxY
      ) {
        selected.push(mesh);
        selectedSet.add(mesh.uuid);
        continue;
      }
    }

    // Handle InstancedMesh (e.g., repeated SketchUp components via openskp)
    if (mesh instanceof THREE.InstancedMesh && mesh.count > 0) {
      if (!mesh.geometry.boundingBox) {
        mesh.geometry.computeBoundingBox();
      }
      if (!mesh.geometry.boundingBox) continue;
      _localBox.copy(mesh.geometry.boundingBox);

      const instStep = Math.max(1, Math.floor(mesh.count / 120));
      let allInside = true;
      let anyInside = false;

      for (let i = 0; i < mesh.count; i += instStep) {
        mesh.getMatrixAt(i, _instMat);
        _worldInstMat.multiplyMatrices(mesh.matrixWorld, _instMat);
        populateBoxCorners(_localBox);

        for (let c = 0; c < 8; c++) {
          _vWorld.copy(_boxCorners[c]).applyMatrix4(_worldInstMat);
          const inFront = projectWorldPointToNdc(_vWorld, camera, _vNdc);
          const inside =
            inFront && isPointInNdcRect(_vNdc, ndcMinX, ndcMaxX, ndcMinY, ndcMaxY);
          if (inside) {
            anyInside = true;
            if (mode === "crossing") break;
          } else {
            allInside = false;
            if (mode === "window") break;
          }
        }
        if (mode === "window" && !allInside) break;
        if (mode === "crossing" && anyInside) break;
      }

      if ((mode === "window" && allInside) || (mode === "crossing" && anyInside)) {
        selected.push(mesh);
        selectedSet.add(mesh.uuid);
      } else if (mode === "crossing") {
        raycastCandidates.push(mesh);
      }
      continue;
    }

    // Standard Mesh vertex / edge test
    const posAttr = mesh.geometry.attributes.position;
    if (!posAttr || posAttr.count === 0) continue;

    if (mode === "window") {
      // Left -> Right: every sampled vertex must project strictly inside the marquee
      const vertCount = posAttr.count;
      const stride = Math.max(1, Math.floor(vertCount / 800));
      let allInside = true;

      for (let i = 0; i < vertCount; i += stride) {
        _vWorld.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        if (
          !projectWorldPointToNdc(_vWorld, camera, _vNdc) ||
          !isPointInNdcRect(_vNdc, ndcMinX, ndcMaxX, ndcMinY, ndcMaxY)
        ) {
          allInside = false;
          break;
        }
      }

      if (allInside) {
        selected.push(mesh);
        selectedSet.add(mesh.uuid);
      }
      continue;
    }

    // Crossing mode (Right -> Left):
    // 1. Check if any sampled vertex falls inside the marquee rectangle
    const vertCount = posAttr.count;
    const stride = Math.max(1, Math.floor(vertCount / 600));
    let hit = false;

    for (let i = 0; i < vertCount; i += stride) {
      _vWorld.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      if (
        projectWorldPointToNdc(_vWorld, camera, _vNdc) &&
        isPointInNdcRect(_vNdc, ndcMinX, ndcMaxX, ndcMinY, ndcMaxY)
      ) {
        hit = true;
        break;
      }
    }

    if (hit) {
      selected.push(mesh);
      selectedSet.add(mesh.uuid);
      continue;
    }

    // 2. Check triangle edges crossing the marquee (catches thin bars/columns/panels)
    const indexAttr = mesh.geometry.index;
    const triCount = indexAttr
      ? Math.floor(indexAttr.count / 3)
      : Math.floor(vertCount / 3);
    const triStride = Math.max(1, Math.floor(triCount / 250));

    for (let t = 0; t < triCount; t += triStride) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      const okA = projectWorldPointToNdc(
        _vWorld.fromBufferAttribute(posAttr, i0).applyMatrix4(mesh.matrixWorld),
        camera,
        _vA
      );
      const okB = projectWorldPointToNdc(
        _vWorld.fromBufferAttribute(posAttr, i1).applyMatrix4(mesh.matrixWorld),
        camera,
        _vB
      );
      const okC = projectWorldPointToNdc(
        _vWorld.fromBufferAttribute(posAttr, i2).applyMatrix4(mesh.matrixWorld),
        camera,
        _vC
      );

      if (
        (okA && okB && segmentIntersectsRect2D(_vA.x, _vA.y, _vB.x, _vB.y, ndcMinX, ndcMaxX, ndcMinY, ndcMaxY)) ||
        (okB && okC && segmentIntersectsRect2D(_vB.x, _vB.y, _vC.x, _vC.y, ndcMinX, ndcMaxX, ndcMinY, ndcMaxY)) ||
        (okC && okA && segmentIntersectsRect2D(_vC.x, _vC.y, _vA.x, _vA.y, ndcMinX, ndcMaxX, ndcMinY, ndcMaxY))
      ) {
        hit = true;
        break;
      }
    }

    if (hit) {
      selected.push(mesh);
      selectedSet.add(mesh.uuid);
    } else {
      // 3. Large flat surface whose vertices/edges all lie outside the marquee: check via 3x3 raycast grid
      raycastCandidates.push(mesh);
    }
  }

  // Run 3x3 interior raycast grid for remaining crossing-mode candidates
  if (mode === "crossing" && raycastCandidates.length > 0) {
    const fracs = [0.15, 0.5, 0.85];
    for (const fx of fracs) {
      for (const fy of fracs) {
        _rayNdc.set(
          ndcMinX + (ndcMaxX - ndcMinX) * fx,
          ndcMinY + (ndcMaxY - ndcMinY) * fy
        );
        raycaster.setFromCamera(_rayNdc, camera);
        const hits = raycaster.intersectObjects(raycastCandidates, false);
        for (const h of hits) {
          if (h.object instanceof THREE.Mesh && !selectedSet.has(h.object.uuid)) {
            selectedSet.add(h.object.uuid);
            selected.push(h.object);
          }
        }
      }
    }
  }

  return selected;
}
