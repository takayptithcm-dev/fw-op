// Vá thư viện openskp 1.11.0 (MIT, © 2024-2026 Ahsan Mehmood) lúc build để đọc file SketchUp nặng nhanh hơn.
// Không sửa node_modules. Kết quả đọc giống hệt bản gốc từng byte, chỉ khác cách dùng bộ nhớ:
//  - mặt và cạnh của mỗi khối chỉ được đọc khi cần dựng lưới, dựng xong thì bỏ ngay (bật bằng `skipAnnotations`);
//  - bỏ phần ghi chú, đường kích thước vì app không dùng tới;
//  - bớt tạo object và chuỗi tạm trong các vòng lặp chạy hàng triệu lần.
// Khi nâng phiên bản openskp mà mã nguồn đổi, bản vá tự bỏ qua và app chạy bằng bản gốc.

const EDITS: Array<[find: string, replace: string]> = [
  [
    `  const view = new DataView(data.buffer, data.byteOffset + offset, 4);
  return view.getUint32(0, true);
}`,
    `  return (data[offset] | data[offset + 1] << 8 | data[offset + 2] << 16 | data[offset + 3] << 24) >>> 0;
}
var F64_BYTES = new Uint8Array(8);
var F64_VIEW = new DataView(F64_BYTES.buffer);`,
  ],
  [
    `  const view = new DataView(data.buffer, data.byteOffset + offset, 8);
  return view.getFloat64(0, true);`,
    `  for (let i = 0; i < 8; i++) F64_BYTES[i] = data[offset + i];
  return F64_VIEW.getFloat64(0, true);`,
  ],
  [
    `    (p) => containerTags.has(tagHexAt(data, p))
  );
}`,
    `    (p) => containerTags.has(tagHexAt(data, p))
  );
}
var NO_CHILDREN = Object.freeze([]);
var NO_PAYLOAD = new Uint8Array(0);
class TlvNode {
  constructor(data, offset, tag, size, children) { this.data = data; this.offset = offset; this.tag = tag; this.size = size; this.children = children; }
  get payload() { return this.children.length > 0 ? NO_PAYLOAD : this.data.subarray(this.offset + 6, this.offset + 6 + this.size); }
}`,
  ],
  [
    `    let children = [];`,
    `    let children = NO_CHILDREN;`,
  ],
  [
    `    const payload = children.length > 0 ? new Uint8Array(0) : data.subarray(pos + 6, pos + 6 + size);
    elements.push({
      offset: pos,
      tag: tagHex,
      size,
      children,
      payload
    });`,
    `    elements.push(new TlvNode(data, pos, tagHex, size, children));`,
  ],
  [
    `    const tagBytes = payload.subarray(pos, pos + 2);
    let tagHex = "";
    for (let i = 0; i < 2; i++) {
      const h = tagBytes[i].toString(16).toUpperCase();
      tagHex += h.length === 1 ? "0" + h : h;
    }`,
    `    const tagHex = tagHexAt(payload, pos);`,
  ],
  [
    `function collectDefs(nodes, defsDict = /* @__PURE__ */ new Map(), options) {`,
    `function collectDefs(nodes, defsDict = /* @__PURE__ */ new Map(), options, meshOf) {`,
  ],
  [
    `          attributeDictionaries: entityAttributeDictionaries(el.children, options),
          builder`,
    `          attributeDictionaries: entityAttributeDictionaries(el.children, options),
          builder,
          mesh: meshOf?.({ offset: el.offset, size: el.size })`,
  ],
  [
    `      collectDefs(el.children, defsDict, options);`,
    `      collectDefs(el.children, defsDict, options, meshOf);`,
  ],
  [
    `  if (edgeFaces.size === 0) return null;`,
    `  if (edgeFaces.size === 0) return null;
  const faceIds = [];
  const faceIndexOf = /* @__PURE__ */ new Map();
  for (const id of builder.faces.keys()) {
    faceIndexOf.set(id, faceIds.length);
    faceIds.push(id);
  }
  const SPAN = faceIds.length + 1;`,
  ],
  [
    `      const left = find(touch(\`\${vId}:\${faces[0]}\`));
      const right = find(touch(\`\${vId}:\${faces[1]}\`));`,
    `      const left = find(touch(vId * SPAN + faceIndexOf.get(faces[0])));
      const right = find(touch(vId * SPAN + faceIndexOf.get(faces[1])));`,
  ],
  [
    `    const normal = builder.faces.get(Number(key.slice(key.indexOf(":") + 1))).normal;`,
    `    const normal = builder.faces.get(faceIds[key % SPAN]).normal;`,
  ],
  [
    `    const key = \`\${vId}:\${fId}\`;`,
    `    const key = vId * SPAN + faceIndexOf.get(fId);`,
  ],
  [
    `        localVMap: /* @__PURE__ */ new Map()`,
    `        localVMap: /* @__PURE__ */ new Map(),
        nextSame: [],
        cornerOf: []`,
  ],
  [
    `          const key = smooth ? \`\${vId},\${u},\${v},\${smooth.root}\` : \`\${vId},\${u},\${v},\${normalKey}\`;
          idx = group.localVMap.get(key);`,
    `          const corner = smooth ? smooth.root : normalKey;
          const first = group.localVMap.get(vId);
          idx = first;
          while (idx !== void 0 && !(group.cornerOf[idx] === corner && group.localUvs[idx][0] === u && group.localUvs[idx][1] === v)) idx = group.nextSame[idx];`,
  ],
  [
    `            group.localVMap.set(key, idx);`,
    `            group.localVMap.set(vId, idx);
            group.nextSame.push(first);
            group.cornerOf.push(corner);`,
  ],
  [
    `    return \`\${String(defId)}|\${matKey}|\${fallbackColor.r},\${fallbackColor.g},\${fallbackColor.b}\${backPart}\`;
  }`,
    `    return \`\${String(defId)}|\${matKey}|\${fallbackColor.r},\${fallbackColor.g},\${fallbackColor.b}\${backPart}\`;
  }
  const recentMeshes = /* @__PURE__ */ new Map();
  function meshBuilder(defId, d) {
    if (!d.mesh) return d.builder;
    let full = recentMeshes.get(defId);
    if (full === void 0) {
      if (recentMeshes.size >= 2) recentMeshes.delete(recentMeshes.keys().next().value);
      recentMeshes.set(defId, full = d.mesh());
    }
    return full;
  }`,
  ],
  [
    `  }
  const faceLayerCache = /* @__PURE__ */ new Map();
  function getFaceLayerSummary(defId) {
    let hit = faceLayerCache.get(defId);
    if (hit !== void 0) return hit;
    const d = defsDict.get(defId);
    hit = d ? summarizeFaceLayers(d.builder, layerIdToName) : { uniformLayer: null, hasUntaggedFace: false };`,
    `  }
  const faceLayerCache = /* @__PURE__ */ new Map();
  function getFaceLayerSummary(defId) {
    let hit = faceLayerCache.get(defId);
    if (hit !== void 0) return hit;
    const d = defsDict.get(defId);
    const full = d && meshBuilder(defId, d);
    hit = d ? { ...summarizeFaceLayers(full, layerIdToName), empty: full.faces.size === 0 } : { uniformLayer: null, hasUntaggedFace: false };`,
  ],
  [
    `    if (!d || d.builder.faces.size === 0) return void 0;
    const summary = getFaceLayerSummary(defId);`,
    `    if (!d) return void 0;
    const summary = getFaceLayerSummary(defId);
    if (summary.empty) return void 0;`,
  ],
  [
    `    const faceGroups = buildLocalFaceGroups(d.builder, {`,
    `    const faceGroups = buildLocalFaceGroups(meshBuilder(defId, d), {`,
  ],
  [
    `  for (const { index, total, node: el } of iterTopLevelLazy(modelData, 0, modelData.length)) {`,
    `  const lazy = options?.skipAnnotations === true;
  const lightTags = lazy ? new Set([...CONTAINER_TAGS].filter((t) => t !== "C409" && t !== "B80B" && t !== "AC0D")) : CONTAINER_TAGS;
  const meshOf = (el) => () => {
    const full = new GeometryBuilder();
    extractGeometryFromNodes(parseTlvRecursive(modelData, el.offset, el.offset + 6 + el.size)[0].children, full, options);
    return full;
  };
  let rootMesh;
  for (const { index, total, node: el } of iterTopLevelLazy(modelData, 0, modelData.length, lightTags)) {`,
  ],
  [
    `      collectDefs([el], defsDict, options);
      scanVertexPositions(el, vertexPositions);`,
    `      collectDefs([el], defsDict, options, lazy ? meshOf : void 0);
      if (!options?.skipAnnotations) scanVertexPositions(el, vertexPositions);`,
  ],
  [
    `        extractGeometryFromNodes(el.children, rootBuilder, options);`,
    `        extractGeometryFromNodes(el.children, rootBuilder, options);
        if (lazy) rootMesh = meshOf({ offset: el.offset, size: el.size });`,
  ],
  [
    `  assignVffAnnotations(modelData, vertexPositions, rootBuilder, defsDict, vffDimensions);`,
    `  if (!options?.skipAnnotations) assignVffAnnotations(modelData, vertexPositions, rootBuilder, defsDict, vffDimensions);`,
  ],
  [
    `    attributeDictionaries: modelAttributeDictionaries,
    builder: rootBuilder`,
    `    attributeDictionaries: modelAttributeDictionaries,
    builder: rootBuilder,
    mesh: rootMesh`,
  ],
];

/** null nếu mã nguồn không khớp bản đã biết */
export function patchOpenSkp(code: string): string | null {
  let out = code;
  for (const [find, replace] of EDITS) {
    const at = out.indexOf(find);
    if (at < 0 || out.indexOf(find, at + 1) >= 0) return null;
    out = out.slice(0, at) + replace + out.slice(at + find.length);
  }
  return out;
}

export function openSkpPlugin() {
  return {
    name: "fw-openskp-memory",
    transform(this: { warn: (message: string) => void }, code: string, id: string) {
      if (!/openskp[\\/]dist[\\/]index\.mjs/.test(id)) return null;
      const patched = patchOpenSkp(code);
      if (patched === null) this.warn("openskp đã đổi phiên bản, bỏ qua bản vá bộ nhớ.");
      return patched === null ? null : { code: patched, map: null };
    },
  };
}
