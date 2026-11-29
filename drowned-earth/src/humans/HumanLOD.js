// Level-of-detail for people, without new assets or new skeletons. Every person's meshes are skinned to their own
// skeleton; a lower level is just a different INDEX BUFFER over the same vertices, so skinning, expressions, wetness
// and materials are untouched and switching is a pointer swap (each level's index is uploaded once and cached).
//
//  - Solid parts (body, clothes, shoes, eyes): vertex clustering. Vertices are snapped to a grid of `cell` metres —
//    and to coarse UV cells, so two sides of a texture seam never merge and smear the texture — each cell keeps one
//    of its own vertices, and triangles that collapse are dropped. Normals, UVs and skin weights are the kept
//    vertex's own, so shading and skinning stay correct.
//  - Hair cards: clustering would crush thin cards, so a level keeps a share of the cards instead (thinner hair
//    at a distance, never a melted shell).
// Index sets for clothes/shoes/hair are cached per proxy (the topology is the same for everyone wearing it).
import * as THREE from 'three';

export const LOD_CELL = [0, 0.024, 0.045, 0.08];      // metres per level (0 = full)
export const HAIR_KEEP = [1, 1, 0.5, 0.3];            // share of hair cards kept per level (thinning shows up close: none at medium)
const cache = new Map();

function attrIndex(arr, n) { return new THREE.BufferAttribute(n > 65535 ? new Uint32Array(arr) : new Uint16Array(arr), 1); }

// returns { index: BufferAttribute, groups: [{start, count, materialIndex}] }
export function clusterLOD(geo, cell, uvCell = 1 / 10) {
  const pos = geo.attributes.position, uv = geo.attributes.uv, ix = geo.index, nv = pos.count;
  const rep = new Int32Array(nv), seen = new Map();
  for (let v = 0; v < nv; v++) {
    const qx = Math.floor(pos.getX(v) / cell), qy = Math.floor(pos.getY(v) / cell), qz = Math.floor(pos.getZ(v) / cell);
    const qu = uv ? Math.floor(uv.getX(v) / uvCell) : 0, qv = uv ? Math.floor(uv.getY(v) / uvCell) : 0;
    const k = `${qx},${qy},${qz},${qu},${qv}`;
    let r = seen.get(k); if (r === undefined) { r = v; seen.set(k, v); }
    rep[v] = r;
  }
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: ix ? ix.count : nv, materialIndex: 0 }];
  const out = [], newGroups = [];
  for (const gr of groups) {
    const s0 = out.length;
    for (let t = gr.start; t < gr.start + gr.count; t += 3) {
      const a = rep[ix ? ix.getX(t) : t], b = rep[ix ? ix.getX(t + 1) : t + 1], c = rep[ix ? ix.getX(t + 2) : t + 2];
      if (a === b || b === c || a === c) continue;
      out.push(a, b, c);
    }
    newGroups.push({ start: s0, count: out.length - s0, materialIndex: gr.materialIndex ?? 0 });
  }
  return { index: attrIndex(out, nv), groups: geo.groups.length ? newGroups : [] };
}
// hair: keep a deterministic share of the cards (pairs of triangles)
export function cardLOD(geo, keep) {
  const ix = geo.index, n = ix ? ix.count : geo.attributes.position.count, out = [];
  for (let t = 0, q = 0; t < n; t += 6, q++) {
    const h = ((q * 2654435761) >>> 0) / 4294967296;
    if (h < keep) for (let k = t; k < Math.min(n, t + 6); k++) out.push(ix ? ix.getX(k) : k);
  }
  return { index: attrIndex(out, geo.attributes.position.count), groups: [] };
}
// the index sets for one mesh: [full, L1, L2, L3]; cached by key (a proxy id) when the topology is shared
export function lodSet(geo, kind, key) {
  // the full level is always this geometry's OWN index. Reduced levels are shared between people only when the
  // fitted mesh really has the same layout (vertex count, index count and a sample of the indices) — two people
  // wearing the same item do not always get identical vertex order, and a borrowed index scrambles the mesh.
  const full = { index: geo.index, groups: geo.groups.map((g) => ({ ...g })) };
  let fp = '';
  if (key) { const ix = geo.index; fp = `${geo.attributes.position.count}:${ix ? ix.count : 0}`; if (ix) for (let i = 0; i < ix.count; i += Math.max(1, Math.floor(ix.count / 64))) fp += ',' + ix.getX(i); }
  const ck = key ? kind + ':' + key + ':' + fp : null;
  let red = ck ? cache.get(ck) : null;
  if (!red) { red = []; for (let l = 1; l < 4; l++) red.push(kind === 'hair' ? cardLOD(geo, HAIR_KEEP[l]) : clusterLOD(geo, LOD_CELL[l])); if (ck) cache.set(ck, red); }
  return [full, ...red];
}
export function applyLOD(geo, set, level) {
  const s = set[level];
  if (geo.index === s.index) return;
  geo.setIndex(s.index);
  geo.clearGroups(); for (const g of s.groups) geo.addGroup(g.start, g.count, g.materialIndex);
}
export const triCount = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
