/** Mẫu quy cách do người dùng tự tạo (mục "08. Khác"), lưu trong trình duyệt và dùng chung cho mọi file 3D. */
import type { ProductionSpecPreset } from "./threeUnits";

type Store = Pick<Storage, "getItem" | "setItem">;
interface SavedSpec {
  text: string;
  unit: string;
}
const KEY = "fwop_custom_specs_v1";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const idOf = (text: string) => `custom:${text.toLowerCase()}`;

function read(store: Store): SavedSpec[] {
  try {
    const list: unknown = JSON.parse(store.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((x): x is SavedSpec => typeof x?.text === "string" && x.text.trim() !== "") : [];
  } catch {
    return [];
  }
}

function write(store: Store, list: SavedSpec[]): boolean {
  try {
    store.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function loadCustomSpecs(store: Store): ProductionSpecPreset[] {
  return read(store).map(({ text, unit }) => ({
    id: idOf(text),
    category: "custom",
    title: text,
    summary: text,
    tag: { category: "custom", material: text, finish: "", spec: "", quantity: 1, unit: unit || "cái", note: "" },
  }));
}

/** false khi trình duyệt không cho lưu */
export function addCustomSpec(store: Store, text: string, unit: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  return write(store, [{ text: clean, unit }, ...read(store).filter((s) => !same(s.text, clean))]);
}

export function removeCustomSpec(store: Store, id: string): boolean {
  return write(store, read(store).filter((s) => idOf(s.text) !== id));
}
