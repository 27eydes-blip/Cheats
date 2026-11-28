// Hollow patrol boats, three variants: the patrol skiff (1 star), the pursuit boat (2–3), the heavy cutter (4–5).
// A lofted, weathered hull (Hulls.buildBoat) in grey-black, plus a detail kit merged into a few meshes per
// variant (built once, shared by every boat of that variant): a low wheelhouse with a windscreen, a raised
// stern, rails and cleats, a bow ram bar, fenders, a roof searchlight housing, antennas, a loudspeaker horn,
// a bow net launcher, coiled rope; running lights and a cold light bar (emissive, no real lights); a hull
// number and the Hollow emblem; 2–4 masked crew as merged silhouettes. Far away only the hull is drawn.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildBoat } from './Hulls.js';

export const VARIANTS = {
  skiff: { name: 'Hollow patrol skiff', hull: { length: 7.2, beam: 2.4, depth: 0.95, deadrise: 0.55, flare: 0.25, sheer: 0.4, transom: 0.85, bow: 0.8 }, crew: 2, house: 0.28, net: false, ram: false, number: 'H-17', speed: 11 },
  pursuit: { name: 'Hollow pursuit boat', hull: { length: 9.5, beam: 2.9, depth: 1.1, deadrise: 0.65, flare: 0.3, sheer: 0.45, transom: 0.9, bow: 0.85 }, crew: 3, house: 0.3, net: true, ram: true, number: 'H-204', speed: 14 },
  cutter: { name: 'Hollow heavy cutter', hull: { length: 13, beam: 3.8, depth: 1.5, deadrise: 0.5, flare: 0.35, sheer: 0.5, transom: 0.95, bow: 0.75 }, crew: 4, house: 0.34, net: true, ram: true, number: 'HC-9', speed: 12 },
};
export const variantFor = (stars) => (stars >= 4 ? 'cutter' : stars >= 2 ? 'pursuit' : 'skiff');

const COLORS = { hull: [0.12, 0.125, 0.13], deck: [0.2, 0.205, 0.21], stripe: [0.3, 0.3, 0.3] };
let M = null;
function mats() {
  if (M) return M;
  M = {
    metal: new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.55, metalness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c1e21, roughness: 0.7, metalness: 0.3 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1b2a30, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.7 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 }),
    rope: new THREE.MeshStandardMaterial({ color: 0x6f6247, roughness: 0.95 }),
    crew: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.9 }),
    mask: new THREE.MeshStandardMaterial({ color: 0xc9c7c0, roughness: 0.55 }),
    bar: new THREE.MeshBasicMaterial({ color: 0x9fdcff, toneMapped: false }),
    red: new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }),
    green: new THREE.MeshBasicMaterial({ color: 0x2aff6a, toneMapped: false }),
    white: new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false }),
  };
  return M;
}
// hull number and the emblem (an original mark: a blank oval mask inside a ring, crossed by a hook-pole)
function decalTexture(num) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.clearRect(0, 0, 256, 64);
  x.strokeStyle = 'rgba(220,220,215,0.85)'; x.fillStyle = 'rgba(220,220,215,0.85)'; x.lineWidth = 3;
  x.beginPath(); x.arc(32, 32, 24, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.ellipse(32, 32, 10, 14, 0, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.moveTo(12, 52); x.lineTo(52, 12); x.stroke(); x.beginPath(); x.arc(52, 12, 5, Math.PI, Math.PI * 2.4); x.stroke();
  x.font = 'bold 34px monospace'; x.fillText(num, 70, 44);
  // worn: knock specks out of the paint
  x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 260; i++) { x.fillRect(Math.random() * 256, Math.random() * 64, 1 + Math.random() * 3, 1 + Math.random() * 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const CACHE = {};
function kit(vid) {
  if (CACHE[vid]) return CACHE[vid];
  const V = VARIANTS[vid], h = V.hull, L = h.length, B = h.beam, D = h.depth;
  const deckY = D * 0.45, by = { metal: [], dark: [], glass: [], rubber: [], rope: [], crew: [], mask: [], bar: [], red: [], green: [], white: [] };
  const put = (role, g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); by[role].push(g.index ? g.toNonIndexed() : g); };
  // wheelhouse, a little aft of midships; windscreen raked back
  const hw = B * 0.62, hl = L * V.house, hh = D * 0.9 + 0.45, hz = L * 0.06;
  put('dark', new THREE.BoxGeometry(hw, hh, hl), 0, deckY + hh / 2, hz);
  put('glass', new THREE.BoxGeometry(hw * 0.92, hh * 0.45, 0.04), 0, deckY + hh * 0.7, hz - hl / 2 - 0.02, -0.35);
  for (const sx of [-1, 1]) put('glass', new THREE.BoxGeometry(0.04, hh * 0.35, hl * 0.6), sx * (hw / 2 + 0.01), deckY + hh * 0.7, hz);
  put('metal', new THREE.BoxGeometry(hw + 0.1, 0.06, hl + 0.1), 0, deckY + hh + 0.03, hz);
  // raised stern deck
  put('dark', new THREE.BoxGeometry(B * 0.8, 0.25, L * 0.18), 0, deckY + 0.12, L * 0.38);
  // rails (posts + top rail) along both sides
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i++) put('metal', new THREE.CylinderGeometry(0.02, 0.02, 0.6, 5), sx * B * 0.42, deckY + 0.3, -L * 0.3 + i * L * 0.13);
    put('metal', new THREE.CylinderGeometry(0.022, 0.022, L * 0.68, 5), sx * B * 0.42, deckY + 0.6, L * 0.02, Math.PI / 2);
    // fenders hung over the side
    for (let i = 0; i < 3; i++) put('rubber', new THREE.CylinderGeometry(0.11, 0.11, 0.5, 8), sx * B * 0.5, deckY - 0.15, -L * 0.15 + i * L * 0.2);
    // cleats
    for (const z of [-L * 0.35, L * 0.4]) put('metal', new THREE.BoxGeometry(0.06, 0.05, 0.22), sx * B * 0.32, deckY + 0.03, z);
  }
  // bow: ram bar (pursuit/cutter), net launcher
  if (V.ram) { put('metal', new THREE.CylinderGeometry(0.05, 0.05, B * 0.7, 8), 0, deckY - 0.25, -L * 0.5 + 0.2, 0, 0, Math.PI / 2); put('metal', new THREE.BoxGeometry(0.1, 0.4, 0.5), 0, deckY - 0.1, -L * 0.47); }
  if (V.net) { put('dark', new THREE.BoxGeometry(0.35, 0.3, 0.45), 0, deckY + 0.3, -L * 0.33); put('metal', new THREE.CylinderGeometry(0.09, 0.1, 0.6, 10), 0, deckY + 0.5, -L * 0.39, Math.PI / 2 - 0.4); }
  // roof: searchlight housing, light bar, antennas, loudspeaker horn
  const roofY = deckY + hh + 0.06;
  put('metal', new THREE.CylinderGeometry(0.16, 0.2, 0.28, 12), 0, roofY + 0.14, hz - hl * 0.3, Math.PI / 2);
  put('bar', new THREE.BoxGeometry(hw * 0.8, 0.07, 0.12), 0, roofY + 0.05, hz + hl * 0.1);
  put('metal', new THREE.CylinderGeometry(0.012, 0.012, 1.6, 4), hw * 0.35, roofY + 0.8, hz + hl * 0.35);
  put('metal', new THREE.CylinderGeometry(0.01, 0.01, 1.1, 4), -hw * 0.35, roofY + 0.55, hz + hl * 0.35);
  put('dark', new THREE.ConeGeometry(0.16, 0.35, 10, 1, true), -hw * 0.25, roofY + 0.2, hz - hl * 0.4, -Math.PI / 2);
  // running lights: red to port, green to starboard, white at the stern
  put('red', new THREE.SphereGeometry(0.05, 6, 4), -hw / 2 - 0.03, deckY + hh * 0.5, hz - hl / 2);
  put('green', new THREE.SphereGeometry(0.05, 6, 4), hw / 2 + 0.03, deckY + hh * 0.5, hz - hl / 2);
  put('white', new THREE.SphereGeometry(0.05, 6, 4), 0, roofY + 0.9, hz + hl * 0.4);
  // coiled rope on the stern deck
  put('rope', new THREE.TorusGeometry(0.22, 0.04, 5, 14), B * 0.2, deckY + 0.28, L * 0.36, Math.PI / 2);
  put('rope', new THREE.TorusGeometry(0.17, 0.04, 5, 14), B * 0.2, deckY + 0.34, L * 0.36, Math.PI / 2);
  // crew: masked silhouettes — one at the wheel, the rest on deck
  const spots = [[0, hz + hl * 0.1], [B * 0.25, -L * 0.25], [-B * 0.25, L * 0.3], [-B * 0.22, -L * 0.18]].slice(0, V.crew);
  for (const [x, z] of spots) {
    put('crew', new THREE.CapsuleGeometry(0.2, 0.9, 3, 6), x, deckY + 0.75, z);
    put('crew', new THREE.SphereGeometry(0.13, 8, 6), x, deckY + 1.45, z);
    const mk = new THREE.SphereGeometry(0.11, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6); mk.scale(0.95, 1.2, 0.6); put('mask', mk, x, deckY + 1.47, z - 0.08, Math.PI / 2);
  }
  const m = mats(), meshes = {};
  for (const [role, list] of Object.entries(by)) if (list.length) meshes[role] = mergeGeometries(list);
  // decals: number + emblem on both bows
  const tex = decalTexture(V.number), dm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: true, polygonOffset: true, polygonOffsetFactor: -2 });
  CACHE[vid] = { meshes, m, dm, deckY, roofY, hz, hl, L, B };
  return CACHE[vid];
}

export function buildHollowBoat(vid) {
  const V = VARIANTS[vid] || VARIANTS.skiff, K = kit(vid);
  const base = buildBoat({ hull: V.hull, colors: COLORS, parts: [] });
  base.rotation.y = 0;
  const detail = new THREE.Group(); detail.name = 'detail';
  const lights = {};
  for (const [role, geo] of Object.entries(K.meshes)) {
    const mesh = new THREE.Mesh(geo, K.m[role]); mesh.castShadow = !['bar', 'red', 'green', 'white', 'glass'].includes(role);
    if (role === 'bar') lights.bar = mesh;
    detail.add(mesh);
  }
  for (const sx of [-1, 1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), K.dm); d.position.set(sx * (V.hull.beam * 0.46), K.deckY - 0.15, -K.L * 0.3); d.rotation.y = sx * Math.PI / 2; detail.add(d); }
  // the light bar's two halves flash red/blue in pursuit (emissive only)
  lights.red = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.12), new THREE.MeshBasicMaterial({ color: 0x330808, toneMapped: false })); lights.red.position.set(-0.3, K.roofY + 0.06, K.hz + K.hl * 0.1);
  lights.blue = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.12), new THREE.MeshBasicMaterial({ color: 0x080818, toneMapped: false })); lights.blue.position.set(0.3, K.roofY + 0.06, K.hz + K.hl * 0.1);
  detail.add(lights.red, lights.blue);
  const g = new THREE.Group(); g.add(base, detail);
  g.userData = { lights, detail, variant: vid, length: V.hull.length, beam: V.hull.beam, roofY: K.roofY, hz: K.hz, hl: K.hl };
  return g;
}
