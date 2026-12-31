import * as THREE from "three";
import type { ModelGroupInfo, PartInfo } from "./threeUnits";
import { containerName, namedByUser } from "./modelGroups";

/**
 * Cây nhóm của mô hình, giống SketchUp và Rhino: nhóm chứa chi tiết và chứa cả nhóm khác.
 * Mỗi chi tiết (mesh) nằm đúng một chỗ trong cây. Cây không bị sửa tại chỗ: mỗi lệnh trả về cây mới,
 * nên hoàn tác chỉ cần đặt lại cây cũ.
 */
export interface GroupNode {
  id: string;
  /** Chỉ nhóm mới có tên ở đây, tên chi tiết lấy từ danh sách chi tiết */
  name?: string;
  /** Chi tiết: uuid của mesh */
  mesh?: string;
  /** Nhóm: các con theo thứ tự */
  children?: GroupNode[];
  /** Nhóm do người dùng gộp, không có trong file gốc */
  isCustom?: boolean;
}

export interface TreeIndex {
  tree: GroupNode[];
  byId: Map<string, GroupNode>;
  /** id nhóm chứa nó, null khi nằm ngoài cùng */
  parent: Map<string, string | null>;
  leaf: Map<string, GroupNode>;
}

export function indexTree(tree: GroupNode[]): TreeIndex {
  const ix: TreeIndex = { tree, byId: new Map(), parent: new Map(), leaf: new Map() };
  const walk = (list: GroupNode[], parent: string | null) => {
    for (const n of list) {
      ix.byId.set(n.id, n);
      ix.parent.set(n.id, parent);
      if (n.mesh) ix.leaf.set(n.mesh, n);
      if (n.children) walk(n.children, n.id);
    }
  };
  walk(tree, null);
  return ix;
}

const meshCache = new WeakMap<GroupNode, string[]>();
export function meshesOf(node: GroupNode): string[] {
  let out = meshCache.get(node);
  if (!out) {
    out = [];
    const walk = (n: GroupNode) => {
      if (n.mesh) out!.push(n.mesh);
      n.children?.forEach(walk);
    };
    walk(node);
    meshCache.set(node, out);
  }
  return out;
}

/** Các nhóm chứa nó, từ ngoài vào trong */
export function pathOf(ix: TreeIndex, id: string): GroupNode[] {
  const path: GroupNode[] = [];
  for (let p = ix.parent.get(id); p; p = ix.parent.get(p)) path.unshift(ix.byId.get(p)!);
  return path;
}

/* ------------------------------------------------------- Dựng cây từ file */

/** `top` là các khối ngoài cùng app nhận ra; bên trong mỗi khối giữ nguyên các nhóm con của file gốc. */
export function buildGroupTree(root: THREE.Object3D, top: ModelGroupInfo[]): { tree: GroupNode[]; leafNames: Map<string, string> } {
  const wanted = new Set(top.map((g) => g.id));
  const found = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    if (wanted.has(o.uuid)) found.set(o.uuid, o);
  });
  const leafNames = new Map<string, string>();

  const dig = (o: THREE.Object3D, allowed: Set<string>): GroupNode | null => {
    const kids = o.children.map((c) => dig(c, allowed)).filter((n): n is GroupNode => n !== null);
    if (allowed.has(o.uuid)) {
      if (kids.length === 0) return { id: o.uuid, mesh: o.uuid };
      kids.unshift({ id: o.uuid, mesh: o.uuid });
    }
    if (kids.length === 0) return null;
    // Mesh có con thì vừa là chi tiết vừa là nhóm, hai thứ phải khác id
    if (kids.length > 1) return { id: allowed.has(o.uuid) ? `nhom-${o.uuid}` : o.uuid, name: containerName(o), children: kids };
    // Lớp vỏ chỉ bọc một thứ thì bỏ vỏ, giữ lại tên người vẽ đã đặt cho vỏ
    const only = kids[0];
    if (!namedByUser(o.name)) return only;
    const name = containerName(o);
    if (only.mesh) leafNames.set(only.mesh, name);
    return only.mesh ? only : { ...only, name };
  };

  const tree = top.map((g): GroupNode => {
    if (g.meshUuids.length === 1) {
      leafNames.set(g.meshUuids[0], g.name);
      return { id: g.id, mesh: g.meshUuids[0] };
    }
    const own = new Set(g.meshUuids);
    const o = found.get(g.id);
    const node = o ? dig(o, own) : null;
    // Khối do app tự gom theo vị trí thì trong file không có nhóm con nào
    const children = node?.children && meshesOf(node).length === own.size ? node.children : g.meshUuids.map((u) => ({ id: u, mesh: u }));
    return { id: own.has(g.id) ? `nhom-${g.id}` : g.id, name: g.name, children };
  });
  return { tree, leafNames };
}

/* ------------------------------------------------------------ Vùng chọn */

/** Đổi danh sách chi tiết đang chọn thành các khối to nhất được chọn trọn vẹn, theo thứ tự trong cây */
export function coverNodes(ix: TreeIndex, meshes: Iterable<string>): GroupNode[] {
  const count = new Map<string, number>();
  const leaves: GroupNode[] = [];
  for (const u of new Set(meshes)) {
    const leaf = ix.leaf.get(u);
    if (!leaf) continue;
    leaves.push(leaf);
    for (let p = ix.parent.get(leaf.id); p; p = ix.parent.get(p)) count.set(p, (count.get(p) ?? 0) + 1);
  }
  const picked = new Set<string>();
  for (const leaf of leaves) {
    let id = leaf.id;
    for (let p = ix.parent.get(id); p && count.get(p) === meshesOf(ix.byId.get(p)!).length; p = ix.parent.get(p)) id = p;
    picked.add(id);
  }
  if (picked.size < 2) return [...picked].map((id) => ix.byId.get(id)!);
  return [...ix.byId.values()].filter((n) => picked.has(n.id));
}

/**
 * Bấm vào một chi tiết thì trúng khối nào. Đang ở trong nhóm `openId` thì trúng con trực tiếp của nhóm đó;
 * bấm ra ngoài thì ra tới nhóm gần nhất còn chứa chỗ bấm.
 */
export function ownerAt(ix: TreeIndex, openId: string | null, mesh: string): { node: GroupNode; open: string | null } | null {
  const leaf = ix.leaf.get(mesh);
  if (!leaf) return null;
  const chain = [...pathOf(ix, leaf.id), leaf];
  for (let open = openId; open; open = ix.parent.get(open) ?? null) {
    const at = chain.findIndex((n) => n.id === open);
    if (at >= 0 && at < chain.length - 1) return { node: chain[at + 1], open };
  }
  return { node: chain[0], open: null };
}

/* --------------------------------------------------------------- Các lệnh */

const without = (list: GroupNode[], ids: Set<string>): GroupNode[] => {
  let changed = false;
  const out: GroupNode[] = [];
  for (const n of list) {
    if (ids.has(n.id)) {
      changed = true;
      continue;
    }
    const kids = n.children && without(n.children, ids);
    if (kids && kids !== n.children) changed = true;
    out.push(kids && kids !== n.children ? { ...n, children: kids } : n);
  }
  return changed ? out : list;
};

/** Thay danh sách con của một nhóm (null là ngoài cùng) */
const editList = (list: GroupNode[], id: string | null, edit: (kids: GroupNode[]) => GroupNode[]): GroupNode[] =>
  id === null
    ? edit(list)
    : list.map((n) => {
        if (!n.children) return n;
        if (n.id === id) return { ...n, children: edit(n.children) };
        const kids = editList(n.children, id, edit);
        return kids.some((k, i) => k !== n.children![i]) ? { ...n, children: kids } : n;
      });

/** Gộp các khối đang chọn thành một nhóm mới, đặt tại nhóm gần nhất chứa tất cả. Dưới hai khối thì trả null. */
export function groupNodes(ix: TreeIndex, meshes: Iterable<string>, id: string, name: string): GroupNode[] | null {
  const nodes = coverNodes(ix, meshes);
  if (nodes.length < 2) return null;
  const paths = nodes.map((n) => pathOf(ix, n.id).map((p) => p.id));
  let depth = 0;
  while (paths[0][depth] !== undefined && paths.every((p) => p[depth] === paths[0][depth])) depth++;
  const home = depth > 0 ? paths[0][depth - 1] : null;
  // Chỗ của khối đầu tiên trong nhóm chung đó, để nhóm mới nằm đúng vị trí cũ trong danh sách
  const first = paths[0][depth] ?? nodes[0].id;
  const ids = new Set(nodes.map((n) => n.id));
  const made: GroupNode = { id, name, children: nodes, isCustom: true };
  return editList(ix.tree, home, (kids) => kids.flatMap((k) => (k.id === first ? [made, ...without([k], ids)] : without([k], ids))));
}

/** Tách nhóm: con của nhóm ra đứng đúng chỗ của nhóm, nhóm con vẫn còn nguyên. `deep` thì tách tới từng chi tiết. */
export function ungroupNodes(tree: GroupNode[], ids: Set<string>, deep = false): GroupNode[] {
  const flat = (n: GroupNode): GroupNode[] => (n.children ? n.children.flatMap(flat) : [n]);
  const walk = (list: GroupNode[]): GroupNode[] => {
    let changed = false;
    const out = list.flatMap((n) => {
      if (!n.children) return [n];
      if (ids.has(n.id)) {
        changed = true;
        return deep ? flat(n) : walk(n.children);
      }
      const kids = walk(n.children);
      if (kids === n.children) return [n];
      changed = true;
      return [{ ...n, children: kids }];
    });
    return changed ? out : list;
  };
  return walk(tree);
}

/** Đưa các khối đang chọn ra khỏi nhóm đang chứa chúng một cấp. Không có gì để đưa ra thì trả null. */
export function moveOut(ix: TreeIndex, meshes: Iterable<string>): GroupNode[] | null {
  const byParent = new Map<string, GroupNode[]>();
  for (const n of coverNodes(ix, meshes)) {
    const p = ix.parent.get(n.id);
    if (p) byParent.set(p, [...(byParent.get(p) ?? []), n]);
  }
  if (byParent.size === 0) return null;
  const moving = new Set([...byParent.values()].flat().map((n) => n.id));
  const walk = (list: GroupNode[]): GroupNode[] =>
    list.flatMap((n) => {
      if (!n.children) return [n];
      const kids = walk(n.children);
      const out = byParent.get(n.id);
      const stay = out ? kids.filter((k) => !moving.has(k.id)) : kids;
      return [stay.length === n.children.length && stay.every((k, i) => k === n.children![i]) ? n : { ...n, children: stay }, ...(out ?? [])];
    });
  return walk(ix.tree);
}

/** Thêm các khối đang chọn vào một nhóm có sẵn. Khối đang chọn chứa chính nhóm đó thì không làm được. */
export function moveInto(ix: TreeIndex, meshes: Iterable<string>, targetId: string): GroupNode[] | null {
  const target = ix.byId.get(targetId);
  if (!target?.children) return null;
  const inTarget = new Set(meshesOf(target));
  const nodes = coverNodes(ix, [...meshes].filter((u) => !inTarget.has(u)));
  const above = new Set(pathOf(ix, targetId).map((n) => n.id));
  if (nodes.length === 0 || nodes.some((n) => above.has(n.id))) return null;
  const left = without(ix.tree, new Set(nodes.map((n) => n.id)));
  return editList(left, targetId, (kids) => [...kids, ...nodes]);
}

export function renameNodes(tree: GroupNode[], names: Map<string, string>): GroupNode[] {
  let changed = false;
  const out = tree.map((n) => {
    if (!n.children) return n;
    const kids = renameNodes(n.children, names);
    const name = names.get(n.id) ?? n.name;
    if (kids === n.children && name === n.name) return n;
    changed = true;
    return { ...n, name, children: kids };
  });
  return changed ? out : tree;
}

/** Tên mặc định cho nhóm mới: số nhỏ nhất chưa dùng */
export function nextGroupName(ix: TreeIndex): string {
  const used = new Set([...ix.byId.values()].map((n) => n.name));
  let i = 1;
  while (used.has(`Nhóm ${i}`)) i++;
  return `Nhóm ${i}`;
}

/* --------------------------------------------------------- Số đo của khối */

type Box = Pick<ModelGroupInfo, "rawSize" | "rawMinY" | "rawCenter" | "layer">;

/** Số đo và tên của từng khối trong cây. Giữ lại số đã tính vì khối không đổi thì số đo không đổi. */
export function nodeInfoReader(parts: Map<string, PartInfo>): (node: GroupNode) => ModelGroupInfo {
  const boxes = new WeakMap<GroupNode, Box>();
  const measure = (node: GroupNode): Box => {
    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    const layers = new Set<string | undefined>();
    for (const u of meshesOf(node)) {
      const p = parts.get(u);
      if (!p) continue;
      const c = [p.rawCenter.x, p.rawCenter.y, p.rawCenter.z];
      const s = [p.rawSize.x, p.rawSize.y, p.rawSize.z];
      min = min.map((v, i) => Math.min(v, c[i] - s[i] / 2));
      max = max.map((v, i) => Math.max(v, c[i] + s[i] / 2));
      layers.add(p.layer);
    }
    const [layer] = layers;
    const size = max.map((v, i) => Math.max(0, v - min[i]));
    const mid = max.map((v, i) => (v + min[i]) / 2);
    return {
      rawSize: { x: size[0], y: size[1], z: size[2] },
      rawMinY: Math.max(0, min[1]),
      rawCenter: { x: mid[0], y: mid[1], z: mid[2] },
      ...(layers.size === 1 && layer ? { layer } : {}),
    };
  };
  return (node) => {
    let box = boxes.get(node);
    if (!box) boxes.set(node, (box = measure(node)));
    const meshUuids = meshesOf(node);
    return {
      id: node.id,
      name: node.mesh ? (parts.get(node.mesh)?.name ?? "Chi tiết") : node.name || "Nhóm",
      meshUuids,
      meshCount: meshUuids.length,
      isCustom: node.isCustom,
      specKey: node.mesh ? `part:${node.mesh}` : `group:${node.id}`,
      ...box,
    };
  };
}
