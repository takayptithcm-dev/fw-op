import { formatSpecSummary, specKeyOf, type ModelGroupInfo, type PartInfo, type ProductionSpecTag } from "./threeUnits";
import type { GroupNode } from "./groupTree";

/** Đang xem: tất cả · chỉ khối chưa gắn quy cách · chỉ khối đã gắn */
export type SpecView = "all" | "untagged" | "tagged";

type SpecMap = Record<string, ProductionSpecTag>;

/** Chi tiết được tính là đã gắn khi chính nó hoặc nhóm chứa nó có quy cách. */
export function taggedMeshUuids(
  parts: Pick<PartInfo, "uuid">[],
  groups: Pick<ModelGroupInfo, "id" | "meshUuids" | "specKey">[],
  specMap: SpecMap
): Set<string> {
  const out = new Set<string>();
  for (const g of groups) if (formatSpecSummary(specMap[specKeyOf(g)])) g.meshUuids.forEach((u) => out.add(u));
  for (const p of parts) if (formatSpecSummary(specMap[`part:${p.uuid}`])) out.add(p.uuid);
  return out;
}

/** Quy cách in lên bản vẽ của một khối. Khối chưa gắn thì gom quy cách của các món bên trong, mỗi loại ghi một lần. */
export function innerSpecText(node: GroupNode | undefined, specMap: SpecMap): string {
  if (!node) return "";
  const own = formatSpecSummary(specMap[node.mesh ? `part:${node.mesh}` : `group:${node.id}`]);
  return own || [...new Set((node.children ?? []).map((c) => innerSpecText(c, specMap)).filter(Boolean))].join(" | ");
}

export function hiddenBySpecView(
  view: SpecView,
  parts: Pick<PartInfo, "uuid">[],
  groups: Pick<ModelGroupInfo, "id" | "meshUuids" | "specKey">[],
  specMap: SpecMap
): string[] {
  if (view === "all") return [];
  const tagged = taggedMeshUuids(parts, groups, specMap);
  if (view === "untagged") return [...tagged];
  return parts.filter((p) => !tagged.has(p.uuid)).map((p) => p.uuid);
}

/**
 * Các lệnh ẩn/hiện đưa vào danh sách ẩn cuối cùng (gồm cả phần do bộ lọc ẩn).
 * Tách ra phần người dùng tự ẩn. Nếu họ bật lại một khối đang bị lọc thì bỏ lọc.
 */
export function resolveManualHidden(next: string[], filtered: string[]): { manual: string[]; keepView: boolean } {
  const nextSet = new Set(next);
  if (filtered.some((u) => !nextSet.has(u))) return { manual: [...nextSet], keepView: false };
  const f = new Set(filtered);
  return { manual: [...nextSet].filter((u) => !f.has(u)), keepView: true };
}

/**
 * Các nhóm nên tự tick khi xuất: nhóm có quy cách riêng, và không chi tiết nào nằm trong hai nhóm
 * (bản vẽ sẽ có tấm đó hai lần). Ưu tiên nhóm nhỏ; nhóm nhỏ phủ không hết thì lấy nhóm lớn.
 */
export function exportGroupPick(groups: Pick<ModelGroupInfo, "id" | "meshUuids" | "specKey">[], specMap: SpecMap): string[] {
  const tagged = groups.filter((g) => g.meshUuids.length > 0 && formatSpecSummary(specMap[specKeyOf(g)]));
  let picked: typeof tagged = [];
  for (const g of [...tagged].sort((a, b) => a.meshUuids.length - b.meshUuids.length)) {
    const covered = new Set(picked.flatMap((p) => p.meshUuids));
    if (g.meshUuids.every((u) => covered.has(u))) continue;
    const mine = new Set(g.meshUuids);
    picked = [...picked.filter((p) => !p.meshUuids.some((u) => mine.has(u))), g];
  }
  const ids = new Set(picked.map((g) => g.id));
  return groups.filter((g) => ids.has(g.id)).map((g) => g.id);
}

/** Hỏi lại trước khi đóng hoặc thay file đang gắn quy cách, vì app không lưu quy cách cho lần mở sau */
export function confirmDropSpecs(count: number): boolean {
  return count === 0 || window.confirm(`Quy cách đã gắn cho ${count} khối sẽ mất vì app không lưu lại. Bạn đã xuất file chưa?\n\nBấm OK để tiếp tục, Huỷ để quay lại.`);
}
