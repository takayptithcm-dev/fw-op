// Giữ đúng cấu trúc của file gốc khi mở: hướng, tên, layer, nhóm, block và khối đang ẩn.
// Các trình nạp của three.js bỏ hoặc đổi những thứ này, nên mỗi định dạng được trả lại ở đây.

import * as THREE from "three";

/** Layer mặc định của SketchUp: khối nằm ở đây coi như không xếp layer */
const NO_LAYER = "Layer0";
/** Dấu ngăn giữa tên và thông tin đi kèm, không thể có trong tên người dùng gõ */
const MARK = "\u0001";
/** Trình nạp GLB giữ tên nguyên gốc ở đây; tên trong `name` đã bị bỏ dấu chấm, dấu gạch chéo... */
const rawName = (o: THREE.Object3D): unknown => o.userData?.name ?? o.userData?.originalName;

/**
 * Nhiều trình nạp xoay file trục Z hướng lên và quy đổi inch bằng cách đặt góc xoay, tỷ lệ lên nút ngoài cùng.
 * Chỉ lấy các con của nút đó thì mất cả hai, nên phải giữ nguyên nút.
 */
export function keepRootTransform(root: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  group.name = root.name || "Loaded3DModel";
  root.updateMatrix();
  if (root instanceof THREE.Group && root.matrix.equals(new THREE.Matrix4())) group.add(...root.children);
  else {
    // Nút này giờ chỉ là vỏ bọc, để tên riêng thì phần chia nhóm sẽ tưởng cả file là một khối
    root.name = "Scene";
    group.add(root);
  }
  group.userData = { ...root.userData };
  group.updateMatrixWorld(true);
  return group;
}

interface SketchUpNode {
  name: string;
  definitionName: string;
  nameIsGenerated?: boolean;
  layer?: string;
  hidden?: boolean;
  children: SketchUpNode[];
}

/** Gửi layer và trạng thái ẩn qua GLB bằng cách ghép vào tên nút; restoreNames tách ra lại */
export function tagSketchUpNames(node: SketchUpNode, hiddenLayers: Record<string, boolean>): void {
  const name = (node.nameIsGenerated ? node.definitionName : node.name) || node.definitionName;
  const layer = node.layer || NO_LAYER;
  const hidden = Boolean(node.hidden || hiddenLayers[layer]);
  node.name = layer !== NO_LAYER || hidden ? `${name}${MARK}${layer}${MARK}${hidden ? 1 : ""}` : name;
  node.children.forEach((c) => tagSketchUpNames(c, hiddenLayers));
}

/** Trả lại tên đúng như trong file gốc, kèm layer và trạng thái ẩn nếu có */
export function restoreNames(root: THREE.Object3D): void {
  root.traverse((o) => {
    const raw = rawName(o);
    if (typeof raw !== "string" || !raw) return;
    const [name, layer, hidden] = raw.split(MARK);
    o.name = name;
    if (o.userData.name) o.userData.name = name;
    if (layer && layer !== NO_LAYER) o.userData.layer = layer;
    if (hidden) o.visible = false;
  });
}

/** Layer của từng mesh: của chính nó, không có thì của nhóm chứa nó */
export function layersOf(root: THREE.Object3D): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (o: THREE.Object3D, inherited: string | undefined) => {
    const layer = typeof o.userData?.layer === "string" && o.userData.layer ? o.userData.layer : inherited;
    if (layer && (o as THREE.Mesh).isMesh) out.set(o.uuid, layer);
    o.children.forEach((c) => walk(c, layer));
  };
  walk(root, undefined);
  return out;
}

/** Các mesh đang bị tắt trong file gốc. App tự quản lý ẩn hiện theo từng mesh nên mọi nút được bật lại. */
export function takeHidden(root: THREE.Object3D): Set<string> {
  const out = new Set<string>();
  const walk = (o: THREE.Object3D, off: boolean) => {
    const hidden = off || !o.visible;
    o.visible = true;
    if (hidden && (o as THREE.Mesh).isMesh) out.add(o.uuid);
    o.children.forEach((c) => walk(c, hidden));
  };
  walk(root, false);
  return out;
}

/** Trên mức này thì để nguyên, vì gộp cần thêm bộ nhớ cho bản sao của lưới */
const MERGE_MAX_VERTICES = 20_000_000;

/** `nodes` chỉ có ở mesh ứng với cả một khối trong file, tức là khối đó không bị tách màu */
type Links = { get(o: object): { meshes?: number; primitives?: number; nodes?: number } | undefined };

/**
 * GLB tách một tấm nhiều màu thành nhiều mesh, mỗi màu một mesh. Người dùng thấy đó là một tấm, nên ghép lại
 * thành một mesh có nhiều vật liệu. `links`: trình nạp cho biết mesh nào đến từ cùng một khối.
 */
export function mergeMaterialSplits(root: THREE.Object3D, links: Links): void {
  const jobs: { parent: THREE.Object3D; parts: THREE.Mesh[] }[] = [];
  root.traverse((parent) => {
    const bySource = new Map<number, THREE.Mesh[]>();
    for (const c of parent.children) {
      const link = links.get(c);
      if (!(c as THREE.Mesh).isMesh || c.children.length > 0 || link?.meshes === undefined || link.primitives === undefined || link.nodes !== undefined) continue;
      if ((c as THREE.SkinnedMesh).isSkinnedMesh || (c as THREE.Mesh).morphTargetInfluences) continue;
      const list = bySource.get(link.meshes);
      if (list) list.push(c as THREE.Mesh);
      else bySource.set(link.meshes, [c as THREE.Mesh]);
    }
    for (const parts of bySource.values()) if (parts.length > 1) jobs.push({ parent, parts });
  });

  const geometries = new Map<string, THREE.BufferGeometry | null>();
  const materials = new Map<string, THREE.Material[]>();
  const sources = new Set(jobs.flatMap((j) => j.parts.map((p) => p.geometry)));
  let vertices = 0;
  for (const g of sources) vertices += g.getAttribute("position")?.count ?? 0;
  if (vertices > MERGE_MAX_VERTICES) return;

  for (const { parent, parts } of jobs) {
    if (parts.some((p) => Array.isArray(p.material))) continue;
    const geoKey = parts.map((p) => p.geometry.uuid).join();
    if (!geometries.has(geoKey)) geometries.set(geoKey, joinGeometries(parts.map((p) => p.geometry)));
    const geometry = geometries.get(geoKey);
    if (!geometry) continue;
    const matKey = parts.map((p) => (p.material as THREE.Material).uuid).join();
    if (!materials.has(matKey)) materials.set(matKey, parts.map((p) => p.material as THREE.Material));
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(geometry, materials.get(matKey)!);
    mesh.name = parent.name;
    parent.children.splice(parent.children.indexOf(parts[0]), 0, mesh);
    mesh.parent = parent;
    parent.remove(...parts);
  }
}

function joinGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const names = Object.keys(list[0].attributes).sort();
  const same = list.every((g) => {
    const own = Object.keys(g.attributes).sort();
    return (
      own.join() === names.join() &&
      own.every((n) => {
        const a = g.attributes[n] as THREE.BufferAttribute;
        const b = list[0].attributes[n] as THREE.BufferAttribute;
        return a.isBufferAttribute && a.itemSize === b.itemSize && a.normalized === b.normalized && a.array.constructor === b.array.constructor;
      })
    );
  });
  if (!same || !names.includes("position")) return null;

  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const attrs = list.map((g) => g.attributes[n] as THREE.BufferAttribute);
    const Kind = attrs[0].array.constructor as new (size: number) => Float32Array;
    const array = new Kind(attrs.reduce((s, a) => s + a.array.length, 0));
    let at = 0;
    for (const a of attrs) {
      array.set(a.array as Float32Array, at);
      at += a.array.length;
    }
    out.setAttribute(n, new THREE.BufferAttribute(array, attrs[0].itemSize, attrs[0].normalized));
  }
  const counts = list.map((g) => g.index?.count ?? g.attributes.position.count);
  const index = new Uint32Array(counts.reduce((a, b) => a + b, 0));
  let at = 0;
  let base = 0;
  list.forEach((g, i) => {
    for (let k = 0; k < counts[i]; k++) index[at + k] = base + (g.index ? g.index.getX(k) : k);
    out.addGroup(at, counts[i], i);
    at += counts[i];
    base += g.attributes.position.count;
  });
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/* ---------------------------------------------------------------- Rhino */

interface RhinoAttributes {
  id?: string;
  name?: string;
  layerIndex?: number;
  groupIds?: number[];
  visible?: boolean;
  isInstanceDefinitionObject?: boolean;
  objectIds?: string[];
}
interface RhinoLayer {
  index?: number;
  name: string;
  id: string;
  parentLayerId?: string;
  visible?: boolean;
}
export interface RhinoData {
  layers: (RhinoLayer | undefined)[];
  groups: { index?: number; name?: string }[];
  objects: { objectType: string; attributes: RhinoAttributes; geometry?: { parentIdefId?: string; xform?: { array: number[] } } }[];
}

/** Layer có nhiều vật rời hơn mức này thì để app tự gom theo vị trí, liệt kê từng vật sẽ không dùng được */
const MAX_LOOSE_PER_LAYER = 120;

/** Dựng lại nhóm, layer, block của file Rhino. three.js đổ mọi vật ra một cấp và bỏ các thông tin này. */
export function arrangeRhino(root: THREE.Object3D, data: RhinoData): void {
  const layerById = new Map(data.layers.filter((l): l is RhinoLayer => Boolean(l)).map((l) => [l.id, l]));
  const layerPath = (index: number | undefined) => {
    const path: string[] = [];
    let visible = true;
    let layer = index === undefined ? undefined : data.layers[index];
    for (let guard = 0; layer && guard < 32; guard++) {
      path.unshift(layer.name);
      if (layer.visible === false) visible = false;
      layer = layer.parentLayerId ? layerById.get(layer.parentLayerId) : undefined;
    }
    return { path, visible };
  };
  const dress = (o: THREE.Object3D, a: RhinoAttributes) => {
    const { path, visible } = layerPath(a.layerIndex);
    if (path.length > 0) o.userData.layer = path.join(" / ");
    o.visible = visible && a.visible !== false;
  };

  // Block: three.js đặt mọi lần chèn ở ngoài cùng, kể cả block nằm trong block, nên dựng lại từ đầu
  const parts = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    const a = o.userData.attributes as RhinoAttributes | undefined;
    if (a?.isInstanceDefinitionObject && a.id) parts.set(a.id, o);
  });
  const defs = new Map(data.objects.filter((o) => o.objectType === "InstanceDefinition").map((o) => [o.attributes.id, o.attributes]));
  const refs = data.objects.filter((o) => o.objectType === "InstanceReference");
  const refById = new Map(refs.map((r) => [r.attributes.id, r]));
  const place = (ref: (typeof refs)[number], depth: number): THREE.Object3D => {
    const def = defs.get(ref.geometry?.parentIdefId);
    const block = new THREE.Group();
    block.name = ref.attributes.name || def?.name || "Block";
    if (ref.geometry?.xform) block.applyMatrix4(new THREE.Matrix4().set(...(ref.geometry.xform.array as Parameters<THREE.Matrix4["set"]>)));
    for (const id of depth < 12 ? def?.objectIds ?? [] : []) {
      const part = parts.get(id);
      const inner = refById.get(id);
      if (part) {
        const copy = part.clone();
        dress(copy, part.userData.attributes);
        block.add(copy);
      } else if (inner) block.add(place(inner, depth + 1));
    }
    dress(block, ref.attributes);
    return block;
  };
  const items: { object: THREE.Object3D; attributes: RhinoAttributes }[] = [];
  for (const o of [...root.children]) {
    const a = o.userData.attributes as RhinoAttributes | undefined;
    root.remove(o);
    if (!a) continue;
    dress(o, a);
    items.push({ object: o, attributes: a });
  }
  for (const ref of refs) if (!ref.attributes.isInstanceDefinitionObject) items.push({ object: place(ref, 0), attributes: ref.attributes });

  // Nhóm: trong Rhino, số nhóm cuối danh sách là nhóm ngoài cùng
  const groupNodes = new Map<string, THREE.Group>();
  const loose = new Map<string, THREE.Object3D[]>();
  for (const { object, attributes } of items) {
    let parent: THREE.Object3D = root;
    let key = "";
    for (const id of [...(attributes.groupIds ?? [])].reverse()) {
      key += `/${id}`;
      let node = groupNodes.get(key);
      if (!node) {
        node = new THREE.Group();
        node.name = (data.groups.find((g) => g?.index === id) ?? data.groups[id])?.name || `Nhóm ${id + 1}`;
        groupNodes.set(key, node);
        parent.add(node);
      }
      parent = node;
    }
    parent.add(object);
    if ((object as THREE.Mesh).isMesh && !object.name) {
      const layer = layerPath(attributes.layerIndex).path.at(-1) ?? "";
      const list = loose.get(layer);
      if (list) list.push(object);
      else loose.set(layer, [object]);
    }
  }
  for (const [layer, list] of loose) {
    if (list.length > MAX_LOOSE_PER_LAYER) continue;
    const label = !layer || /^default$/i.test(layer) ? "Khối" : layer;
    list.forEach((o, i) => (o.name = `${label} ${String(i + 1).padStart(2, "0")}`));
  }
  root.userData.trueStructure = true;
}
