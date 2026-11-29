import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { LAYER_FX } from '../render/Pipeline.js';

// Dressing for a bar room, attached to its raft: the neon sign, bottles on the
// shelves, glasses on the counter and tables, string lights across the front
// and ceiling, a chalk menu, a haze of smoke, and the band + crowd sound.
// Everything brightens with the night and with how full the room is.
const _v = new THREE.Vector3();
let bottleGeo, glassGeo, mugGeo, bulbGeo, bottleLiqGeo, labelGeo;

function lathe(points, seg = 10) { return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
function geos(light) {
  if (bottleGeo) return;
  // light presets: fewer sides (7 not 10) on the lathed glassware; a bar holds a couple of hundred of them
  const S = light ? 7 : 10;
  // a wine/spirit bottle: punt, body, shoulder, neck, lip
  bottleGeo = light ? lathe([[0.001, 0], [0.036, 0], [0.036, 0.19], [0.03, 0.225], [0.013, 0.25], [0.012, 0.32], [0.001, 0.32]], S)   // light: no punt or lip ring
    : lathe([[0.001, 0.01], [0.034, 0.0], [0.036, 0.02], [0.036, 0.19], [0.03, 0.225], [0.013, 0.25], [0.012, 0.31], [0.015, 0.315], [0.012, 0.32], [0.001, 0.32]], S);
  glassGeo = lathe([[0.001, 0], [0.032, 0], [0.034, 0.005], [0.038, 0.1], [0.035, 0.1], [0.03, 0.008], [0.001, 0.008]], S);
  mugGeo = lathe([[0.001, 0], [0.042, 0], [0.045, 0.13], [0.041, 0.13], [0.038, 0.01], [0.001, 0.01]], S);
  bulbGeo = new THREE.SphereGeometry(0.03, 8, 6);
  bottleLiqGeo = lathe([[0.001, 0.012], [0.032, 0.012], [0.032, 0.19], [0.001, 0.19]], light ? 6 : 8);
  labelGeo = new THREE.CylinderGeometry(0.0372, 0.0372, 0.075, S, 1, true).translate(0, 0.115, 0);
}
// a paper label: a band, a title scrawl, a couple of lines (shared; colour comes per instance)
let labelTex;
function labelTexture() {
  if (labelTex) return labelTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 32; const x = c.getContext('2d');
  x.fillStyle = '#e8e0cc'; x.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 4; i++) { const ox = i * 32; x.fillStyle = 'rgba(60,30,20,.75)'; x.fillRect(ox + 4, 6, 20, 3); x.fillStyle = 'rgba(40,40,40,.45)'; x.fillRect(ox + 5, 14, 16, 1.5); x.fillRect(ox + 5, 19, 12, 1.5); x.fillStyle = 'rgba(120,20,15,.6)'; x.fillRect(ox + 3, 25, 24, 2); }
  for (let i = 0; i < 200; i++) { x.fillStyle = `rgba(80,60,30,${Math.random() * 0.12})`; x.fillRect(Math.random() * 128, Math.random() * 32, 2, 2); }
  labelTex = new THREE.CanvasTexture(c); labelTex.colorSpace = THREE.SRGBColorSpace; return labelTex;
}

// a neon sign: tubes bent into hand-lettered words on a dark painted board
function neonTexture(text, c1, c2) {
  const W = 1024, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  let size = 120; x.font = `italic 700 ${size}px Georgia, 'Times New Roman', serif`;
  while (x.measureText(text).width > W * 0.9 && size > 40) { size -= 4; x.font = `italic 700 ${size}px Georgia, 'Times New Roman', serif`; }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineCap = 'round';
  const tx = W / 2, ty = H * 0.52;
  // glass tube housing (dark), then the glow, then the hot core
  x.strokeStyle = 'rgba(40,40,40,0.9)'; x.lineWidth = 16; x.strokeText(text, tx, ty);
  x.shadowColor = c1; x.shadowBlur = 40; x.strokeStyle = c1; x.lineWidth = 9; x.strokeText(text, tx, ty);
  x.shadowBlur = 14; x.strokeStyle = c1; x.lineWidth = 6; x.strokeText(text, tx, ty);
  x.shadowBlur = 0; x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 2; x.strokeText(text, tx, ty);
  // an underline flourish in the second colour
  x.shadowColor = c2; x.shadowBlur = 24; x.strokeStyle = c2; x.lineWidth = 6;
  x.beginPath(); x.moveTo(W * 0.18, H * 0.86); x.bezierCurveTo(W * 0.4, H * 0.94, W * 0.6, H * 0.78, W * 0.82, H * 0.86); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function boardTexture(w, h, tint) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = tint; x.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 5; i++) { x.fillStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.15})`; x.fillRect(0, i * 26, 512, 2); }
  for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; x.fillRect(Math.random() * 512, Math.random() * 128, 2 + Math.random() * 30, 1); }
  for (const [bx, by] of [[12, 12], [500, 12], [12, 116], [500, 116]]) { x.fillStyle = '#777'; x.beginPath(); x.arc(bx, by, 5, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function menuTexture(bar, drinks) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 640; const x = c.getContext('2d');
  x.fillStyle = '#1d211e'; x.fillRect(0, 0, 512, 640);
  for (let i = 0; i < 2000; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`; x.fillRect(Math.random() * 512, Math.random() * 640, 1 + Math.random() * 3, 1); }
  x.fillStyle = '#efe9da'; x.textAlign = 'center'; x.font = 'italic 44px Georgia'; x.fillText(bar.dry ? 'Tea' : 'Tonight', 256, 70);
  x.font = '26px Georgia'; x.textAlign = 'left';
  bar.drinks.forEach((id, i) => {
    const d = drinks[id]; if (!d) return;
    const y = 140 + i * 82;
    x.fillStyle = d.banned ? '#f0b0a0' : '#efe9da'; x.fillText(d.name.slice(0, 22), 36, y);
    x.textAlign = 'right'; x.fillText(d.price ? `${d.price} ${d.cur}` : 'free', 476, y); x.textAlign = 'left';
    if (d.banned) { x.font = 'italic 18px Georgia'; x.fillStyle = '#c99'; x.fillText('(ask quietly)', 40, y + 26); x.font = '26px Georgia'; }
  });
  x.font = 'italic 20px Georgia'; x.fillStyle = '#bdb6a6'; x.textAlign = 'center';
  x.fillText(bar.dry ? 'Pay what you can. Or don\'t.' : 'No fighting. (Fighting outside: 1 scrap)', 256, 610);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function dressBar(ctx, raft, anchors, bars) {
  geos(ctx.settings.isLight);
  const out = { anchors, groups: [], raft, emitters: [], signs: [], bulbs: [], hazes: [], lights: [], world: (a) => _v.set(a.x, a.y + 1.5, a.z).applyMatrix4(raft.root.matrixWorld).clone() };
  const glassM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.82, depthWrite: false });
  const mugM = new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.5, metalness: 0.3 });
  for (const a of anchors) {
    const bar = bars[a.id]; if (!bar) continue;
    const g = new THREE.Group(); g.name = 'bar:' + a.id;
    // ---- neon sign on a painted board above the awning
    const sw = a.sign.w, sh = sw * 0.25;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(sw + 0.3, sh + 0.2), new THREE.MeshStandardMaterial({ map: boardTexture(sw, sh, a.style === 'smoke' ? '#1b1a1d' : a.style === 'garden' ? '#2a3a2c' : a.style === 'forge' ? '#2a1d18' : '#2b211a'), roughness: 0.85 }));
    board.position.set(a.sign.x, a.sign.y, a.sign.z - 0.02);
    const neonM = new THREE.MeshBasicMaterial({ map: neonTexture(bar.sign, bar.signColor, bar.signColor2), transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1, 1, 1) });
    const neon = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), neonM);
    neon.position.set(a.sign.x, a.sign.y, a.sign.z + 0.01);
    // a soft halo behind the tubes (same texture, bigger, additive) so the sign glows instead of sitting flat
    const neonGlowM = new THREE.MeshBasicMaterial({ map: neonM.map, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 0.5 });
    const neonGlow = new THREE.Mesh(new THREE.PlaneGeometry(sw * 1.18, sh * 1.6), neonGlowM); neonGlow.position.set(a.sign.x, a.sign.y, a.sign.z + 0.005);
    g.add(board, neonGlow, neon);
    // the sign's own coloured light on the deck below
    const sl = new THREE.PointLight(new THREE.Color(bar.signColor), 0, 9, 2); sl.position.set(a.sign.x, a.sign.y - 0.6, a.sign.z + 1.2); g.add(sl);
    out.signs.push({ m: neonM, glow: neonGlowM, light: sl, bar, flick: Math.random() * 10 });
    // ---- bottles: squat, tall and long-necked shapes from one instanced lathe (non-uniform scale), glass colours,
    // a label on most, a fill level each, dust on the old ones, and gaps where things got drunk. 3 draw calls.
    const cols = [0x5a3210, 0x1d3f1f, 0xb8c8c0, 0x3a2810, 0x203a5e, 0x6a1c18, 0x2c2a26, 0x8a6a2a];
    const liqCols = [0x7a3d0c, 0x9a6a1a, 0x3a1a0a, 0x6a1410, 0xc8b070, 0x4a5a1a, 0x2a1810];
    const slots = [];
    for (const shf of a.shelves) for (let xx = shf.x0; xx < shf.x1 - 0.05; xx += 0.075 + Math.random() * 0.05) { if (Math.random() < 0.13) { xx += 0.08; continue; } slots.push([xx, shf.y, shf.z + (Math.random() - 0.5) * 0.08]); }
    for (const tb of a.tables) if (Math.random() < 0.75) slots.push([tb.x + (Math.random() - 0.5) * 0.4, tb.y, tb.z + (Math.random() - 0.5) * 0.3]);
    const nb = slots.length;
    const bottleM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.05, transparent: true, opacity: 0.8, depthWrite: false });
    const liqM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, transparent: true, opacity: 0.92 });
    const labM = new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.95 });
    const bottles = new THREE.InstancedMesh(bottleGeo, bottleM, nb), liqs = new THREE.InstancedMesh(bottleLiqGeo, liqM, nb), labs = new THREE.InstancedMesh(labelGeo, labM, nb);
    let k = 0, kl = 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), dust = new THREE.Color(0x6e665a);
    for (const [bx, by, bz] of slots) {
      const shape = Math.random(), s0 = 0.8 + Math.random() * 0.35;
      const sx = s0 * (shape < 0.3 ? 1.3 : shape < 0.7 ? 1 : 0.82), sy = s0 * (shape < 0.3 ? 0.72 : shape < 0.7 ? 1 : 1.3);
      m4.compose(p.set(bx, by, bz), q.setFromAxisAngle(_v.set(0, 1, 0), Math.random() * 6), sc.set(sx, sy, sx));
      bottles.setMatrixAt(k, m4); col.setHex(cols[Math.floor(Math.random() * cols.length)]).lerp(dust, Math.random() < 0.35 ? 0.25 + Math.random() * 0.35 : 0); bottles.setColorAt(k, col);
      const fill = Math.random() < 0.12 ? 0.02 : 0.15 + Math.random() * 0.85;
      m4.compose(p.set(bx, by, bz), q, sc.set(sx * 0.98, sy * fill, sx * 0.98)); liqs.setMatrixAt(k, m4); liqs.setColorAt(k, col.setHex(liqCols[Math.floor(Math.random() * liqCols.length)]));
      if (Math.random() < 0.72) { m4.compose(p.set(bx, by, bz), q, sc.set(sx, sy, sx)); labs.setMatrixAt(kl, m4); labs.setColorAt(kl, col.setHSL(0.08 + Math.random() * 0.06, 0.25 + Math.random() * 0.3, 0.55 + Math.random() * 0.3)); kl++; }
      k++;
    }
    bottles.count = k; liqs.count = k; labs.count = kl; g.add(liqs, labs, bottles);
    // ---- glasses and mugs on the counter and tables
    const spots = [];
    for (let i = 0; i < 6; i++) spots.push([a.counter.x0 + 0.4 + Math.random() * (a.counter.x1 - a.counter.x0 - 0.8), a.counter.y, a.counter.z + (Math.random() - 0.5) * 0.3]);
    for (const tb of a.tables) for (let i = 0; i < 3; i++) spots.push([tb.x + (Math.random() - 0.5) * 0.6, tb.y, tb.z + (Math.random() - 0.5) * 0.5]);
    const glasses = new THREE.InstancedMesh(glassGeo, glassM, spots.length), mugs = new THREE.InstancedMesh(mugGeo, mugM, spots.length);
    let gi = 0, mi = 0;
    for (const [sx, sy, sz] of spots) { m4.compose(p.set(sx, sy, sz), q.identity(), sc.set(1, 1, 1)); if (a.style === 'forge' || Math.random() < 0.4) mugs.setMatrixAt(mi++, m4); else glasses.setMatrixAt(gi++, m4); }
    glasses.count = gi; mugs.count = mi; g.add(glasses, mugs);
    // a stub of candle on each table (the candle bar has its own, lit): wax + a small warm flame, 2 draw calls
    if (a.style !== 'candle' && a.tables.length) {
      candleGeo ||= new THREE.CylinderGeometry(0.022, 0.024, 0.14, 10);
      flameGeo ||= new THREE.SphereGeometry(0.012, 6, 4).scale(1, 1.8, 1);
      const wax = new THREE.InstancedMesh(candleGeo, new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.6 }), a.tables.length);
      const flameM = new THREE.MeshBasicMaterial({ color: 0xffb050, toneMapped: false }); flameM.userData.base = new THREE.Color(0xffa040).multiplyScalar(0.8);
      const fl = new THREE.InstancedMesh(flameGeo, flameM, a.tables.length);
      a.tables.forEach((tb, i) => { const h = 0.4 + Math.random() * 0.7, x = tb.x + 0.15, z = tb.z - 0.1; m4.compose(p.set(x, tb.y + 0.07 * h, z), q.identity(), sc.set(1, h, 1)); wax.setMatrixAt(i, m4); m4.makeTranslation(x, tb.y + 0.14 * h + 0.02, z); fl.setMatrixAt(i, m4); });
      g.add(wax, fl); out.bulbs.push(flameM);
    }
    // ---- chalk menu on the back wall
    const menu = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0), new THREE.MeshStandardMaterial({ map: menuTexture(bar, ctx.data.nightlife.drinks), roughness: 0.9 }));
    menu.position.set(a.counter.x1 + 0.6, a.y + 1.7, a.counter.z - 1.0 + 0.02); g.add(menu);
    // ---- string lights: catenaries across the awning and the ceiling
    const runs = [
      [[a.x - a.W / 2 + 0.2, a.y + a.H - 0.35, a.front + 1.8], [a.x + a.W / 2 - 0.2, a.y + a.H - 0.35, a.front + 1.8], 0.35],
      [[a.x - a.W / 2 + 0.3, a.y + a.H - 0.15, a.z - a.D / 2 + 0.6], [a.x + a.W / 2 - 0.3, a.y + a.H - 0.15, a.front - 0.2], 0.4],
      [[a.x + a.W / 2 - 0.3, a.y + a.H - 0.15, a.z - a.D / 2 + 0.6], [a.x - a.W / 2 + 0.3, a.y + a.H - 0.15, a.front - 0.2], 0.4],
    ];
    const bulbCol = a.style === 'smoke' ? 0x7fffe0 : a.style === 'candle' ? 0xffc070 : a.style === 'garden' ? 0xfff0b0 : 0xffb050;
    const bulbM = new THREE.MeshBasicMaterial({ color: bulbCol, toneMapped: false }); bulbM.userData.base = new THREE.Color(bulbCol).multiplyScalar(0.7);   // warm, not a white disc
    const wireM = new THREE.LineBasicMaterial({ color: 0x1a1612 });
    const nBulbs = runs.reduce((s, [p0, p1]) => s + Math.floor(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) / 0.45), 0);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbM, nBulbs);
    let bi = 0;
    const glowPts = [];
    for (const [p0, p1, sag] of runs) {
      const n = Math.floor(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) / 0.45);
      const pts = [];
      for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector3(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - Math.sin(t * Math.PI) * sag, p0[2] + (p1[2] - p0[2]) * t)); }
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireM));
      for (let i = 1; i < n; i++) { const t = i / n; m4.makeTranslation(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - Math.sin(t * Math.PI) * sag - 0.05, p0[2] + (p1[2] - p0[2]) * t); bulbs.setMatrixAt(bi++, m4); }
      for (let i = 1; i < n; i++) { const t = i / n; glowPts.push(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t - Math.sin(t * Math.PI) * sag - 0.05, p0[2] + (p1[2] - p0[2]) * t); }
    }
    bulbs.count = bi; g.add(bulbs);
    out.bulbs.push(bulbM);
    // a soft glow round every bulb: one point cloud (one draw call) instead of a sprite per few bulbs
    const glowG = new THREE.BufferGeometry(); glowG.setAttribute('position', new THREE.Float32BufferAttribute(glowPts, 3));
    const glowM = new THREE.PointsMaterial({ map: ctx.fx.glowMaterial.map, color: bulbCol, size: 0.34, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    glowM.userData.base = new THREE.Color(bulbCol).multiplyScalar(0.55); glowM.userData.glow = true;
    const glow = new THREE.Points(glowG, glowM); glow.layers.set(LAYER_FX); g.add(glow); out.bulbs.push(glowM);
    // ---- haze: a few big soft sprites inside, warm at night
    for (let i = 0; i < 3; i++) {
      const hz = new THREE.Sprite(new THREE.SpriteMaterial({ map: ctx.fx.glowMaterial.map, color: a.style === 'smoke' ? 0x9fb8b0 : 0xd9b48a, transparent: true, opacity: 0, depthWrite: false }));
      hz.scale.set(4, 2.2, 1); hz.position.set(a.x - 2.5 + i * 2.5, a.y + 2.1, a.z); hz.layers.set(LAYER_FX); g.add(hz); out.hazes.push(hz);
    }
    // ---- a warm fill light inside (the pooled lantern lights do the rest)
    const fill = new THREE.PointLight(a.style === 'smoke' ? 0x9fffe6 : a.style === 'forge' ? 0xff7a30 : 0xffb070, 0, 10, 1.6); fill.position.set(a.x, a.y + 2.2, a.z + 0.4); g.add(fill); out.lights.push({ l: fill, bar, base: a.style === 'forge' ? 6 : 4 });
    styleDressing(ctx, g, a, out);
    raft.root.add(g); out.groups.push(g);
    // ---- the band and the crowd, as positional sound
    const posFn = (v) => v.set(a.stage.x, a.y + 1.2, a.stage.z).applyMatrix4(raft.root.matrixWorld);
    const nl = ctx.nightlife;
    if (!bar.dry) out.emitters.push(ctx.audio?.addEmitter({ type: 'band', style: bar.band, seed: a.id.length * 7, pos: posFn, gainFn: () => (nl.isOpen(bar) ? 0.35 + nl.crowd(bar) * 0.65 : 0) }));
    else out.emitters.push(ctx.audio?.addEmitter({ type: 'band', style: 'hymn', seed: 3, pos: posFn, gainFn: () => (nl.isOpen(bar) ? 0.4 : 0) }));
    out.emitters.push(ctx.audio?.addEmitter({ type: 'barCrowd', pos: (v) => v.set(a.x, a.y + 1.4, a.z + 1).applyMatrix4(raft.root.matrixWorld), gainFn: () => nl.crowd(bar) * (bar.dry ? 0.25 : 1) }));
  }
  // heavy interior dressing (bottles, glassware, clutter) is inside a closed room: don't draw it from outside
  for (const g of raft.root.children) if (/^bar:/.test(g.name)) g.traverse((o) => {
    if (!o.isMesh || !o.geometry || out.bulbs.includes(o) || o.material?.toneMapped === false) return;   // lit bulbs stay
    const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    if (tri > 3000) { o.userData.cullDist = 45; ctx.distCull?.add(o); }
  });
  return out;
}

export function tickBars(ctx, nl, dt) {
  const night = ctx.time.out.night, t = ctx.state.playTime || 0, pp = ctx.player.position;
  for (const d of nl.dressed.values()) {
    // a bar's dressing (bottles, glassware, string lights, signs) is only drawn within 70 m (90 on the better presets):
    // the Fermentary's was ~70 draw calls in a view of Portage, 320 m away
    const far = d.raft && d.raft.root.position.distanceToSquared(pp) > (ctx.settings.isLight ? 70 * 70 : 90 * 90);
    for (const g of d.groups || []) if (g.visible === far) g.visible = !far;
    if (far) continue;
    for (const s of d.signs) {
      const open = nl.isOpen(s.bar);
      // neon: off by day; at night a hum and the odd flicker of a tired tube
      s.flick -= dt;
      let k = open ? 0.35 + night * 1.5 : 0.05;
      if (open && s.flick < 0) { if (s.flick < -0.15) s.flick = 3 + Math.random() * 12; else k *= Math.random() < 0.5 ? 0.25 : 0.9; }
      s.m.color.setScalar(k); s.glow?.color.setScalar(k * 0.45);
      s.light.intensity = open ? night * 3.5 * (k / 1.85) : 0;
    }
    for (const b of d.bulbs) { if (b.isSpriteMaterial) b.opacity = night * 0.55; else b.color.copy(b.userData.base).multiplyScalar(b.userData.glow ? night * 1.0 : 0.25 + night * 1.1); }
    for (const L of d.lights) L.l.intensity = nl.isOpen(L.bar) ? L.base * (0.3 + night * 0.9) * (0.92 + Math.sin(t * 7 + L.base) * 0.04) : 0;
    for (const hz of d.hazes) hz.material.opacity = night * 0.08 * (d.hazeK || 1);
    d.tick?.(dt, night);
  }
}

// ---------------------------------------------------------------- per-style identity
let candleGeo, jarGeo, potGeo, linkGeo, flameGeo;
function styleDressing(ctx, g, a, out) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  if (a.style === 'forge') {
    // sparks raining from a grinder somewhere above, and chains hung from the beams
    const N = 120, pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), life = new Float32Array(N);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffa040, size: 0.05, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    sparks.frustumCulled = false; sparks.layers.set(LAYER_FX); g.add(sparks);
    const src = [a.x - 2.5, a.y + a.H - 0.2, a.z - 0.8];
    out.tick = (dt, night) => {
      for (let i = 0; i < N; i++) {
        life[i] -= dt;
        if (life[i] <= 0) { life[i] = 0.6 + Math.random() * 0.9; pos.set([src[0] + (Math.random() - 0.5) * 0.3, src[1], src[2] + (Math.random() - 0.5) * 0.3], i * 3); vel.set([(Math.random() - 0.5) * 2.2, Math.random() * 1.2, (Math.random() - 0.5) * 2.2], i * 3); }
        vel[i * 3 + 1] -= 9.8 * dt;
        for (let k = 0; k < 3; k++) pos[i * 3 + k] += vel[i * 3 + k] * dt;
        if (pos[i * 3 + 1] < a.y + 0.05) { pos[i * 3 + 1] = a.y + 0.05; vel[i * 3 + 1] *= -0.3; vel[i * 3] *= 0.5; vel[i * 3 + 2] *= 0.5; }
      }
      geo.attributes.position.needsUpdate = true;
      sparks.material.opacity = 0.5 + night * 0.5;
    };
    linkGeo ||= new THREE.TorusGeometry(0.035, 0.009, 5, 10);
    const linkM = new THREE.MeshStandardMaterial({ color: 0x3a3632, metalness: 0.8, roughness: 0.45 });
    const n = 4 * 14; const links = new THREE.InstancedMesh(linkGeo, linkM, n); let k = 0;
    for (let c = 0; c < 4; c++) { const cx = a.x - 4 + c * 2.6, cz2 = a.z + (c % 2 ? 0.6 : -0.4); for (let i = 0; i < 14; i++) { m4.compose(p.set(cx, a.y + a.H - 0.05 - i * 0.06 - Math.sin(i / 13 * Math.PI) * 0.0, cz2), q.setFromAxisAngle(_v.set(0, 1, 0), i % 2 ? Math.PI / 2 : 0), sc.set(1, 1, 1)); links.setMatrixAt(k++, m4); } }
    g.add(links);
  }
  if (a.style === 'garden') {
    // fermentation jars along the counter and hanging planters
    jarGeo ||= new THREE.LatheGeometry([[0.001, 0], [0.12, 0], [0.14, 0.04], [0.15, 0.3], [0.1, 0.38], [0.08, 0.42], [0.09, 0.44], [0.001, 0.44]].map(([r, y]) => new THREE.Vector2(r, y)), 14);
    // smoky green-brown glass, contents you can see (a liquid plus whatever's pickling in it), a cloth lid, a paper
    // label, no two alike: on the counter and along the top shelf
    const jarM = new THREE.MeshStandardMaterial({ color: 0x8a9478, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.42, depthWrite: false });
    const liquidM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, transparent: true, opacity: 0.9 });
    const bitsM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
    const lidM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const jlabM = new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.95 });
    const liquid = new THREE.LatheGeometry([[0.001, 0.01], [0.13, 0.01], [0.14, 0.26], [0.001, 0.26]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
    const bitG = new THREE.IcosahedronGeometry(0.035, 0), lidG = new THREE.CylinderGeometry(0.11, 0.1, 0.04, 10).translate(0, 0.455, 0), jlabG = new THREE.CylinderGeometry(0.152, 0.152, 0.11, 14, 1, true).translate(0, 0.16, 0);
    const where = [];
    for (let i = 0; i < 7; i++) where.push([a.counter.x0 + 0.5 + i * ((a.counter.x1 - a.counter.x0 - 1) / 6) + (Math.random() - 0.5) * 0.15, a.counter.y, a.counter.z - 0.05 + (Math.random() - 0.5) * 0.1]);
    const top = a.shelves[a.shelves.length - 1]; for (let i = 0; i < 6; i++) where.push([top.x0 + 0.3 + i * ((top.x1 - top.x0 - 0.6) / 5), top.y, top.z]);
    const nj = where.length, BITS = 4;
    const jars = new THREE.InstancedMesh(jarGeo, jarM, nj), liq = new THREE.InstancedMesh(liquid, liquidM, nj), bits = new THREE.InstancedMesh(bitG, bitsM, nj * BITS), lids = new THREE.InstancedMesh(lidG, lidM, nj), jl = new THREE.InstancedMesh(jlabG, jlabM, nj);
    const fills = [0x7a4a12, 0x4a5a1e, 0x6a1f18, 0x4a3018, 0x9a7a2a, 0x3a4a3a], bitC = [0x3a5a1a, 0xa04a1a, 0xd8c890, 0x5a2a3a], c2 = new THREE.Color();
    let nbits = 0, njl = 0;
    where.forEach(([x, y, z], i) => {
      const s0 = (z === top.z ? 0.55 : 0.8) + Math.random() * 0.3, sy = s0 * (0.85 + Math.random() * 0.35);
      m4.compose(p.set(x, y, z), q.setFromAxisAngle(_v.set(0, 1, 0), Math.random() * 6), sc.set(s0, sy, s0)); jars.setMatrixAt(i, m4); lids.setMatrixAt(i, m4); lids.setColorAt(i, c2.setHSL(0.07 + Math.random() * 0.05, 0.3, 0.3 + Math.random() * 0.25));
      if (Math.random() < 0.8) { jl.setMatrixAt(njl, m4); jl.setColorAt(njl++, c2.setHSL(0.1, 0.2, 0.6 + Math.random() * 0.25)); }
      const f = 0.35 + Math.random() * 0.6; m4.compose(p.set(x, y, z), q, sc.set(s0, sy * f, s0)); liq.setMatrixAt(i, m4); liq.setColorAt(i, c2.setHex(fills[Math.floor(Math.random() * fills.length)]));
      const bc = bitC[Math.floor(Math.random() * bitC.length)];
      for (let b = 0; b < BITS; b++) { m4.compose(p.set(x + (Math.random() - 0.5) * 0.14 * s0, y + (0.04 + Math.random() * 0.2 * f) * sy, z + (Math.random() - 0.5) * 0.14 * s0), q.setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 3, 0)), sc.set(s0 * (0.7 + Math.random() * 0.6), s0 * (1 + Math.random()), s0)); bits.setMatrixAt(nbits, m4); bits.setColorAt(nbits++, c2.setHex(bc).multiplyScalar(0.7 + Math.random() * 0.4)); }
    });
    jl.count = njl; bits.count = nbits;
    g.add(liq, bits, jl, lids, jars);
    potGeo ||= new THREE.LatheGeometry([[0.001, 0], [0.12, 0], [0.18, 0.2], [0.19, 0.22], [0.001, 0.22]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
    const potM = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.85 });
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3f6a2a, roughness: 0.7, side: THREE.DoubleSide });
    // five pots, their hanging cords and 35 trailing leaves: three draw calls (merged), not 75
    const potGs = [], leafGs = [], cordPts = [];
    for (let i = 0; i < 5; i++) {
      const px = a.x - a.W / 2 + 1.2 + i * (a.W - 2.4) / 4, py = a.y + a.H - 0.75, pz = a.z + (i % 2 ? 0.8 : -0.6);
      potGs.push(potGeo.clone().translate(px, py, pz));
      cordPts.push(new THREE.Vector3(px, py + 0.22, pz), new THREE.Vector3(px, a.y + a.H, pz));
      // trailing leaves: a few curved strips hanging over the rim
      for (let k = 0; k < 7; k++) {
        const L = 0.3 + Math.random() * 0.5, strip = new THREE.PlaneGeometry(0.05, L, 1, 6); strip.translate(0, -L / 2, 0);
        const P = strip.attributes.position; for (let j = 0; j < P.count; j++) P.setZ(j, Math.pow(-P.getY(j) / L, 2) * 0.12);
        const ang = (k / 7) * 6.28; strip.rotateY(-ang + Math.PI / 2); strip.translate(px + Math.cos(ang) * 0.17, py + 0.2, pz + Math.sin(ang) * 0.17); leafGs.push(strip);
      }
    }
    g.add(new THREE.Mesh(mergeGeometries(potGs), potM), new THREE.Mesh(mergeGeometries(leafGs), leafM));
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(cordPts), new THREE.LineBasicMaterial({ color: 0x3a3026 })));
  }
  if (a.style === 'candle') {
    // candles on every table and along the counter, each with a flame
    candleGeo ||= new THREE.CylinderGeometry(0.022, 0.024, 0.14, 10);
    const waxM = new THREE.MeshStandardMaterial({ color: 0xefe6d2, roughness: 0.6 });
    const spots = [];
    for (const tb of a.tables) for (let i = 0; i < 4; i++) spots.push([tb.x + (Math.random() - 0.5) * 0.5, tb.y, tb.z + (Math.random() - 0.5) * 0.4]);
    for (let i = 0; i < 9; i++) spots.push([a.counter.x0 + 0.3 + i * (a.counter.x1 - a.counter.x0 - 0.6) / 8, a.counter.y, a.counter.z]);
    const wax = new THREE.InstancedMesh(candleGeo, waxM, spots.length);
    const flameM = ctx.fx.glowMaterial.clone(); flameM.color = new THREE.Color(0xffb050);
    spots.forEach(([x, y, z], i) => { const h = 0.6 + Math.random() * 0.8; m4.compose(p.set(x, y + 0.07 * h, z), q.identity(), sc.set(1, h, 1)); wax.setMatrixAt(i, m4); const f = new THREE.Sprite(flameM); f.scale.set(0.07, 0.12, 1); f.position.set(x, y + 0.14 * h + 0.04, z); f.layers.set(LAYER_FX); g.add(f); });
    g.add(wax);
    const flicker = [];
    for (const tb of a.tables) { const l = new THREE.PointLight(0xffa850, 0, 3.5, 2); l.position.set(tb.x, tb.y + 0.3, tb.z); g.add(l); flicker.push(l); }
    out.tick = (dt, night) => { const t = performance.now() / 1000; flicker.forEach((l, i) => { l.intensity = (0.5 + night * 1.6) * (0.85 + Math.sin(t * 9 + i * 3) * 0.08 + Math.sin(t * 23 + i) * 0.05); }); };
  }
  if (a.style === 'smoke') {
    // painted ships on the walls, and a thicker haze
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d');
    const paintShip = (ox, oy, hue) => { x.fillStyle = `hsl(${hue},35%,22%)`; x.fillRect(ox, oy, 240, 230); x.strokeStyle = '#c9b48a'; x.lineWidth = 6; x.strokeRect(ox + 3, oy + 3, 234, 224); x.fillStyle = '#d8cfb8'; x.beginPath(); x.moveTo(ox + 40, oy + 150); x.lineTo(ox + 200, oy + 150); x.lineTo(ox + 180, oy + 180); x.lineTo(ox + 60, oy + 180); x.fill(); x.fillStyle = '#efe6d0'; x.beginPath(); x.moveTo(ox + 120, oy + 40); x.lineTo(ox + 120, oy + 145); x.lineTo(ox + 60, oy + 145); x.fill(); x.beginPath(); x.moveTo(ox + 128, oy + 60); x.lineTo(ox + 128, oy + 145); x.lineTo(ox + 180, oy + 145); x.fill(); x.strokeStyle = `hsl(${hue + 30},30%,55%)`; x.lineWidth = 3; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(ox + 10, oy + 190 + i * 9); for (let k = 0; k <= 22; k++) x.lineTo(ox + 10 + k * 10, oy + 190 + i * 9 + Math.sin(k + i) * 3); x.stroke(); } };
    paintShip(8, 13, 200); paintShip(264, 13, 170);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
    art.position.set(a.x - a.W / 2 + 0.08, a.y + 1.8, a.z); art.rotation.y = Math.PI / 2; g.add(art);
    for (const hz of out.hazes) hz.scale.set(5, 2.6, 1);
    out.hazeK = 2.2;
  }
}
