// Town structures: what makes Portage, Greentide, Rusthold, the Vigil and Lowlight look like themselves. Everything
// is boxes emitted into the raft's Builder (merged per material per raft, so a whole town costs a handful of draw
// calls); small lights go to out.glows (one point cloud per raft), smoke to out.smoke, sounds to out.sounds, NPC
// spots to out.spots, and props people walk round to out.obstacles. Colours are linear RGB.
const W = [0.36, 0.27, 0.2], DARK = [0.16, 0.13, 0.11];
const post = (b, x, y, z, h, w = 0.08, m = 'wood', c = W) => b.box(x - w, y, z - w, x + w, y + h, z + w, m, { color: c, collide: false });

export function townStructure(b, st, y, rng, out) {
  const { x, z } = st, ry = st.ry || 0, col = st.color;
  const glow = (gx, gy, gz, color = 0xffa040) => out.glows.push({ x: gx, y: gy, z: gz, color });
  switch (st.type) {
    // ======================================================== PORTAGE: the trading hub
    case 'crane': { // a red-and-ochre cargo crane: lattice mast, a long jib out over the water, a hook on a line
      const h = st.h || 13, c1 = col || [0.55, 0.16, 0.1], c2 = [0.7, 0.55, 0.15];
      for (const [px, pz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) post(b, x + px, y, z + pz, h, 0.09, 'metal', c1);
      for (let k = 1; k < h; k += 1.6) b.box(x - 0.55, y + k, z - 0.55, x + 0.55, y + k + 0.07, z + 0.55, 'metal', { color: c2, collide: false });
      b.box(x - 0.7, y, z - 0.7, x + 0.7, y + 0.6, z + 0.7, 'metal', { color: DARK });
      const L = st.jib || 9, dx = Math.cos(ry), dz = -Math.sin(ry);
      b.boxR(x + dx * (L / 2 - 1), y + h + 0.2, z + dz * (L / 2 - 1), L + 2, 0.35, 0.35, ry, 'metal', { color: c2, collide: false });
      b.boxR(x - dx * 1.6, y + h - 0.3, z - dz * 1.6, 1.4, 1.0, 1.0, ry, 'container', { color: [0.3, 0.3, 0.28], collide: false }); // counterweight
      b.box(x + dx * (L - 1.5) - 0.02, y + h - 4, z + dz * (L - 1.5) - 0.02, x + dx * (L - 1.5) + 0.02, y + h + 0.1, z + dz * (L - 1.5) + 0.02, 'rope', { color: [0.3, 0.28, 0.24], collide: false });
      b.box(x + dx * (L - 1.5) - 0.15, y + h - 4.4, z + dz * (L - 1.5) - 0.06, x + dx * (L - 1.5) + 0.15, y + h - 4, z + dz * (L - 1.5) + 0.06, 'metal', { color: [0.2, 0.2, 0.2], collide: false });
      glow(x, y + h + 0.6, z, 0xff3020);   // the warning lamp you see from the sea
      out.obstacles.push({ x, z, r: 0.9 });
      break;
    }
    case 'scales': { // a hanging merchant's scale: a frame, a beam, two pans on chains
      post(b, x - 0.9, y, z, 2.2); post(b, x + 0.9, y, z, 2.2);
      b.box(x - 1, y + 2.15, z - 0.06, x + 1, y + 2.25, z + 0.06, 'wood', { color: W, collide: false });
      b.box(x - 0.55, y + 1.95, z - 0.03, x + 0.55, y + 2.0, z + 0.03, 'metal', { color: [0.6, 0.5, 0.25], collide: false });
      for (const s of [-0.5, 0.5]) { b.box(x + s - 0.005, y + 1.45, z - 0.005, x + s + 0.005, y + 1.95, z + 0.005, 'rope', { color: [0.5, 0.45, 0.3], collide: false }); b.box(x + s - 0.18, y + 1.4, z - 0.18, x + s + 0.18, y + 1.45, z + 0.18, 'metal', { color: [0.65, 0.5, 0.25], collide: false }); }
      out.spots.push({ x, z: z + 1.0, kind: 'sell', face: Math.PI });
      break;
    }
    case 'priceboard': { // a hand-painted price board: a slab with painted bands (teal, faded red, yellow)
      post(b, x - 0.75, y, z, 2.3, 0.05); post(b, x + 0.75, y, z, 2.3, 0.05);
      b.boxR(x, y + 1.7, z, 1.6, 1.0, 0.05, ry, 'wood', { color: [0.22, 0.36, 0.34], collide: false });
      for (let i = 0; i < 4; i++) b.boxR(x - 0.15 + (rng.next() - 0.5) * 0.2, y + 2.05 - i * 0.22, z + 0.03, 0.9 + rng.next() * 0.3, 0.07, 0.01, ry, 'plastic', { color: rng.pick([[0.75, 0.68, 0.5], [0.7, 0.25, 0.18], [0.85, 0.7, 0.2]]), collide: false });
      break;
    }
    case 'awninglane': { // a run of canvas awnings over a lane, in faded red / yellow / teal stripes
      const n = st.n || 4, len = st.len || 10;
      for (let i = 0; i < n; i++) { const ax = x - len / 2 + (i + 0.5) * (len / n); post(b, ax - 0.9, y, z - 1.4, 2.6, 0.05); post(b, ax - 0.9, y, z + 1.4, 2.6, 0.05);
        b.boxR(ax, y + 2.65, z, len / n - 0.1, 0.04, 3.0, 0, 'canvas', { color: [[0.62, 0.22, 0.16], [0.72, 0.6, 0.22], [0.2, 0.42, 0.42]][i % 3], rx: (i % 2 ? 0.08 : -0.08), collide: false }); }
      out.spots.push({ x, z, kind: 'lane' });
      break;
    }
    case 'bellpost': { // the market bell
      post(b, x, y, z, 3.2, 0.1); b.box(x - 0.5, y + 3.1, z - 0.06, x + 0.5, y + 3.2, z + 0.06, 'wood', { color: W, collide: false });
      b.box(x - 0.16, y + 2.65, z - 0.16, x + 0.16, y + 3.05, z + 0.16, 'metal', { color: [0.55, 0.42, 0.2], collide: false });
      out.sounds.push({ type: 'bell', x, y: y + 2.8, z, freq: 420, k: 0.5, rate: 40 });
      break;
    }
    // ======================================================== GREENTIDE: the growers
    case 'terrace': { // stepped beds, three high, wet soil and green rows
      for (let k = 0; k < 3; k++) { const h = 0.35 + k * 0.4, d = 2.4 - k * 0.7; b.box(x - 2, y, z - d / 2 + k * 0.35, x + 2, y + h, z + d / 2 + k * 0.35, 'wood', { color: [0.33 - k * 0.03, 0.25, 0.17] }); b.box(x - 1.9, y + h, z - d / 2 + 0.1 + k * 0.35, x + 1.9, y + h + 0.05, z + d / 2 - 0.1 + k * 0.35, 'mud', { color: [0.2, 0.16, 0.1], collide: false });
        for (let i = 0; i < 6; i++) out.plants.push([x - 1.6 + i * 0.64, y + h + 0.05, z + k * 0.35 + (rng.next() - 0.5) * 0.3]); }
      out.spots.push({ x, z: z + 1.8, kind: 'garden' });
      break;
    }
    case 'greenhouse': { // a patched greenhouse: wood frame, glass and milky plastic panes, plants inside. big = the landmark
      const w = st.w || 5, d = st.d || 3.4, h = st.h || 2.8, big = h > 5;
      for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) post(b, x + px * w / 2, y, z + pz * d / 2, h, 0.06);
      for (let i = 0; i <= Math.round(w / 1.2); i++) { const gx = x - w / 2 + i * (w / Math.round(w / 1.2)); b.boxR(gx, y + h + (big ? 1.2 : 0.5), z, 0.06, 0.06, d + 0.2, 0, 'wood', { color: W, collide: false });
        b.boxR(gx, y + h / 2, z - d / 2, 0.05, h, 0.05, 0, 'wood', { color: W, collide: false }); b.boxR(gx, y + h / 2, z + d / 2, 0.05, h, 0.05, 0, 'wood', { color: W, collide: false }); }
      for (const s of [-1, 1]) b.boxR(x, y + h + (big ? 0.6 : 0.25), z + s * d / 4, w, 0.02, d / 2 + 0.25, 0, rng.chance(0.6) ? 'glass' : 'plastic', { color: [0.7, 0.78, 0.7], rx: s * (big ? 0.6 : 0.28), collide: false });
      for (const s of [-1, 1]) b.box(x - w / 2, y, z + s * d / 2 - 0.01, x + w / 2, y + h, z + s * d / 2 + 0.01, 'glass', { color: [0.6, 0.72, 0.62], collide: true });
      for (let i = 0; i < Math.round(w * 1.5); i++) out.plants.push([x - w / 2 + 0.4 + rng.next() * (w - 0.8), y + 0.05, z + (rng.next() - 0.5) * (d - 0.8)]);
      if (big) glow(x, y + h + 1.6, z, 0xfff0a0);
      out.spots.push({ x: x + w / 2 + 0.8, z, kind: 'garden' });
      break;
    }
    case 'hydro': { // hydroponic troughs on trestles, plants floating in rafts, a pump
      for (let i = 0; i < 3; i++) { const tz = z - 1 + i; b.box(x - 1.8, y + 0.7, tz - 0.25, x + 1.8, y + 0.9, tz + 0.25, 'plastic', { color: [0.25, 0.45, 0.4] }); post(b, x - 1.6, y, tz, 0.7, 0.04, 'metal', [0.4, 0.4, 0.38]); post(b, x + 1.6, y, tz, 0.7, 0.04, 'metal', [0.4, 0.4, 0.38]);
        for (let k = 0; k < 5; k++) out.plants.push([x - 1.4 + k * 0.7, y + 0.9, tz]); }
      b.box(x + 2, y, z - 0.3, x + 2.5, y + 0.5, z + 0.3, 'metal', { color: [0.3, 0.32, 0.3] });
      out.sounds.push({ type: 'drip', x, y: y + 0.8, z });
      break;
    }
    case 'barrels': { // a cluster of rain barrels with funnels
      for (let i = 0; i < (st.n || 5); i++) { const bx = x + (i % 3) * 0.75 - 0.75, bz = z + Math.floor(i / 3) * 0.75; b.boxR(bx, y + 0.5, bz, 0.6, 1.0, 0.6, rng.next(), 'plastic', { color: rng.pick([[0.22, 0.32, 0.5], [0.3, 0.4, 0.25], [0.4, 0.32, 0.22]]) }); b.boxR(bx, y + 1.05, bz, 0.7, 0.06, 0.7, 0.4, 'canvas', { color: [0.3, 0.35, 0.3], collide: false }); }
      out.obstacles.push({ x, z: z + 0.4, r: 1.1 });
      break;
    }
    case 'trellis': { // a vine trellis: a wooden grid with green climbing up it
      for (let i = 0; i < 5; i++) post(b, x - 2 + i, y, z, 2.4, 0.03);
      for (let k = 0; k < 4; k++) b.box(x - 2, y + 0.5 + k * 0.6, z - 0.02, x + 2, y + 0.53 + k * 0.6, z + 0.02, 'wood', { color: W, collide: false });
      for (let i = 0; i < 10; i++) out.plants.push([x - 1.9 + rng.next() * 3.8, y + 0.2 + rng.next() * 1.8, z]);
      break;
    }
    case 'pond': { // a fish pond in a sunk tank, lily pads
      b.box(x - 1.6, y, z - 1.1, x + 1.6, y + 0.45, z + 1.1, 'wood', { color: [0.3, 0.25, 0.18] });
      b.box(x - 1.45, y + 0.4, z - 0.95, x + 1.45, y + 0.42, z + 0.95, 'glass', { color: [0.12, 0.25, 0.22], collide: false });
      for (let i = 0; i < 5; i++) b.boxR(x + (rng.next() - 0.5) * 2.4, y + 0.43, z + (rng.next() - 0.5) * 1.5, 0.28, 0.01, 0.28, rng.next() * 3, 'foliage', { color: [0.3, 0.5, 0.25], collide: false });
      out.spots.push({ x, z: z + 1.6, kind: 'fish' });
      break;
    }
    case 'planters': { // hanging planters on a beam, trailing green; and a set of wind chimes
      post(b, x - 2, y, z, 2.6); post(b, x + 2, y, z, 2.6); b.box(x - 2, y + 2.55, z - 0.05, x + 2, y + 2.65, z + 0.05, 'wood', { color: W, collide: false });
      for (let i = 0; i < 4; i++) { const px = x - 1.5 + i; b.box(px - 0.005, y + 2.0, z - 0.005, px + 0.005, y + 2.55, z + 0.005, 'rope', { color: [0.5, 0.45, 0.35], collide: false }); b.box(px - 0.18, y + 1.75, z - 0.18, px + 0.18, y + 2.0, z + 0.18, 'wood', { color: [0.45, 0.3, 0.2], collide: false }); out.plants.push([px, y + 1.6, z]); }
      for (let i = 0; i < 5; i++) b.box(x + 1.75 + i * 0.04, y + 2.0 - i * 0.05, z - 0.01, x + 1.765 + i * 0.04, y + 2.5, z + 0.01, 'metal', { color: [0.7, 0.68, 0.6], collide: false });
      out.sounds.push({ type: 'chimes', x: x + 1.8, y: y + 2.2, z });
      break;
    }
    // ======================================================== RUSTHOLD: the metalworkers
    case 'furnace': { // a brick-and-plate furnace with a glowing mouth, a stack and smoke
      b.box(x - 1.3, y, z - 1.1, x + 1.3, y + 2.2, z + 1.1, 'rust', { color: [0.3, 0.18, 0.12] });
      b.box(x - 0.55, y + 0.5, z + 1.1, x + 0.55, y + 1.3, z + 1.14, 'emissiveWarm', { collide: false });
      b.box(x - 0.3, y + 2.2, z - 0.3, x + 0.3, y + 5.5, z + 0.3, 'metal', { color: DARK, collide: false });
      glow(x, y + 0.9, z + 1.3, 0xff6018); glow(x, y + 1.0, z + 1.6, 0xff4010);
      out.smoke.push({ x, y: y + 5.6, z, kind: 'exhaust' });
      out.fires.push({ x, y: y + 0.9, z: z + 1.3 });
      out.sounds.push({ type: 'fire', x, y: y + 1, z }, { type: 'steam', x, y: y + 2, z });
      out.spots.push({ x: x + 1.8, z: z + 1.4, kind: 'hammer' });
      break;
    }
    case 'chimney': { // the tall stack you see from the sea: riveted bands, a glowing lip, a plume
      const h = st.h || 16;
      b.box(x - 0.8, y, z - 0.8, x + 0.8, y + h, z + 0.8, 'rust', { color: [0.25, 0.15, 0.1] });
      for (let k = 2; k < h; k += 2.5) b.box(x - 0.86, y + k, z - 0.86, x + 0.86, y + k + 0.12, z + 0.86, 'metal', { color: [0.18, 0.2, 0.24], collide: false });
      b.box(x - 0.9, y + h, z - 0.9, x + 0.9, y + h + 0.2, z + 0.9, 'emissiveWarm', { collide: false });
      glow(x, y + h + 0.4, z, 0xff5010);
      out.smoke.push({ x, y: y + h + 0.5, z, kind: 'exhaust' }, { x, y: y + h + 0.5, z, kind: 'exhaust' });
      out.obstacles.push({ x, z, r: 1.2 });
      break;
    }
    case 'gantry': { // a gantry crane over the deck with a chain hoist and a plate hanging from it
      const w = st.w || 8, h = st.h || 6.5;
      for (const s of [-1, 1]) { post(b, x + s * w / 2, y, z - 0.4, h, 0.15, 'metal', [0.45, 0.25, 0.12]); post(b, x + s * w / 2, y, z + 0.4, h, 0.15, 'metal', [0.45, 0.25, 0.12]); out.obstacles.push({ x: x + s * w / 2, z, r: 0.6 }); }
      b.box(x - w / 2 - 0.2, y + h, z - 0.5, x + w / 2 + 0.2, y + h + 0.5, z + 0.5, 'metal', { color: [0.5, 0.3, 0.12], collide: false });
      b.box(x + 0.6 - 0.02, y + 2.6, z - 0.02, x + 0.6 + 0.02, y + h, z + 0.02, 'metal', { color: [0.15, 0.15, 0.15], collide: false });
      b.boxR(x + 0.6, y + 2.2, z, 1.6, 0.8, 0.04, 0.2, 'rust', { color: [0.4, 0.22, 0.14], collide: false });
      break;
    }
    case 'anvil': { b.box(x - 0.25, y, z - 0.2, x + 0.25, y + 0.55, z + 0.2, 'metal', { color: DARK }); b.box(x - 0.45, y + 0.55, z - 0.17, x + 0.4, y + 0.75, z + 0.17, 'metal', { color: [0.25, 0.27, 0.3] }); b.box(x + 0.4, y + 0.62, z - 0.08, x + 0.6, y + 0.72, z + 0.08, 'metal', { color: [0.25, 0.27, 0.3], collide: false });
      out.spots.push({ x: x - 0.9, z, kind: 'hammer', face: Math.PI / 2 }); out.sounds.push({ type: 'hammer', x, y: y + 0.8, z, rate: 0.7 }); glow(x, y + 0.78, z, 0xff8a30); break; }
    case 'scrapheap': { // a hill of scrap: plates, beams, a drum, a car door
      for (let i = 0; i < (st.n || 22); i++) { const a = rng.next() * 6.28, r = rng.next() * 1.8, hh = (1.8 - r) * 0.9; b.boxR(x + Math.cos(a) * r, y + 0.2 + rng.next() * hh, z + Math.sin(a) * r, 0.3 + rng.next() * 1.4, 0.05 + rng.next() * 0.4, 0.2 + rng.next() * 0.9, rng.next() * 3, rng.chance(0.5) ? 'rust' : 'metal', { color: rng.pick([[0.42, 0.22, 0.12], [0.22, 0.24, 0.28], [0.35, 0.3, 0.25], [0.5, 0.28, 0.15]]), collide: false, rx: rng.next() * 0.8, rz: rng.next() * 0.8 }); }
      b.collider(x - 1.6, y, z - 1.6, x + 1.6, y + 1.4, z + 1.6);
      out.obstacles.push({ x, z, r: 2.0 });
      break;
    }
    case 'walkway': { // a riveted catwalk at head height along the deck, with rails
      const len = st.len || 8, h = st.h || 2.6;
      for (let i = 0; i <= Math.round(len / 2.5); i++) post(b, x - len / 2 + i * (len / Math.round(len / 2.5)), y, z, h, 0.06, 'metal', [0.25, 0.26, 0.3]);
      b.box(x - len / 2, y + h, z - 0.5, x + len / 2, y + h + 0.06, z + 0.5, 'metal', { color: [0.3, 0.31, 0.34] });
      for (const s of [-1, 1]) b.box(x - len / 2, y + h + 0.95, z + s * 0.5 - 0.02, x + len / 2, y + h + 1.0, z + s * 0.5 + 0.02, 'metal', { color: [0.5, 0.3, 0.12], collide: false });
      break;
    }
    case 'shutters': { // a heavy shuttered workshop front, corrugated, half up, sparks inside
      b.box(x - 2.5, y, z - 1.5, x + 2.5, y + 3, z - 1.4, 'container', { color: [0.25, 0.27, 0.3] });
      for (const s of [-1, 1]) b.box(x + s * 2.45 - 0.05, y, z - 1.5, x + s * 2.45 + 0.05, y + 3, z + 1.5, 'container', { color: [0.25, 0.27, 0.3] });
      b.box(x - 2.5, y + 3, z - 1.5, x + 2.5, y + 3.12, z + 1.5, 'rust', { color: [0.35, 0.2, 0.12] });
      b.box(x - 2.4, y + 1.9, z + 1.45, x + 2.4, y + 3, z + 1.5, 'container', { color: [0.42, 0.28, 0.16], collide: false });   // the shutter, half up
      glow(x, y + 0.9, z, 0xff7020);
      out.spots.push({ x, z: z + 0.2, kind: 'repair' });
      break;
    }
    // ======================================================== THE VIGIL: the faithful (dread, never gore)
    case 'belltower': { // the drowned-bell tower: tall, black, a bell that hangs wrong, candles all the way up
      const h = st.h || 17;
      for (const [px, pz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) post(b, x + px, y, z + pz, h, 0.16, 'wood', [0.12, 0.1, 0.09]);
      for (let k = 1.5; k < h; k += 2.2) { b.box(x - 1.2, y + k, z - 1.2, x + 1.2, y + k + 0.1, z + 1.2, 'wood', { color: [0.14, 0.12, 0.1], collide: false }); glow(x + 1.25, y + k + 0.25, z + 1.25, 0xffb060); glow(x - 1.25, y + k + 0.25, z - 1.25, 0xffb060); }
      b.boxR(x, y + h + 1.2, z, 3.0, 0.1, 3.0, 0.785, 'wood', { color: [0.1, 0.09, 0.08], rx: 0.5, collide: false });
      b.boxR(x, y + h + 1.2, z, 3.0, 0.1, 3.0, 0.785, 'wood', { color: [0.1, 0.09, 0.08], rx: -0.5, collide: false });
      b.boxR(x + 0.15, y + h - 1.0, z, 1.0, 1.1, 1.0, 0.3, 'metal', { color: [0.18, 0.2, 0.18], rz: 0.12, collide: false });   // the bell, tilted, green with age
      b.box(x - 1.15, y, z - 1.15, x + 1.15, y + 2.4, z + 1.15, 'wood', { color: [0.1, 0.09, 0.08] });
      out.sounds.push({ type: 'bell', x, y: y + h - 1, z, freq: 78, k: 1.4, rate: 26 });
      out.obstacles.push({ x, z, r: 1.6 });
      break;
    }
    case 'shrine': { // the tide-shrine: a tall pole wound with a spiral of tide-marks, candles at its foot
      post(b, x, y, z, st.h || 6, 0.12, 'wood', [0.2, 0.17, 0.14]);
      for (let i = 0; i < 26; i++) { const a = i * 0.55, r = 0.18 + i * 0.002; b.boxR(x + Math.cos(a) * r, y + 0.6 + i * 0.2, z + Math.sin(a) * r, 0.12, 0.03, 0.04, -a, 'tile', { color: [0.75, 0.72, 0.62], collide: false }); }
      for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28, cx = x + Math.cos(a) * 0.7, cz = z + Math.sin(a) * 0.7, h = 0.08 + rng.next() * 0.16; b.box(cx - 0.025, y, cz - 0.025, cx + 0.025, y + h, cz + 0.025, 'tile', { color: [0.85, 0.82, 0.7], collide: false }); glow(cx, y + h + 0.04, cz, 0xffa850); }
      out.spots.push({ x, z: z + 1.3, kind: 'pray', face: Math.PI });
      out.obstacles.push({ x, z, r: 0.9 });
      break;
    }
    case 'chapel': { // a narrow chapel: steep roof, a door with no handle, a candle in every window
      const w = 2.4, d = st.d || 4.5, h = 3.6;
      b.boxR(x, y + h / 2, z, w, h, d, ry, 'wood', { color: [0.2, 0.18, 0.16], collide: true });
      b.boxR(x, y + h + 0.6, z - w * 0.22, 0.08, 1.6, d + 0.3, ry, 'wood', { color: [0.12, 0.11, 0.1], rx: 0, rz: 0.75, collide: false });
      b.boxR(x, y + h + 0.6, z + w * 0.22, 0.08, 1.6, d + 0.3, ry, 'wood', { color: [0.12, 0.11, 0.1], rz: -0.75, collide: false });
      b.box(x - 0.45, y, z + d / 2, x + 0.45, y + 2.1, z + d / 2 + 0.04, 'black', {});   // the door: no handle
      for (const s of [-1, 1]) for (let k = 0; k < 2; k++) { const wz = z - d / 4 + k * d / 2.2; b.box(x + s * (w / 2 + 0.01) - 0.01, y + 1.6, wz - 0.25, x + s * (w / 2 + 0.01) + 0.01, y + 2.4, wz + 0.25, 'emissiveWarm', { collide: false }); glow(x + s * (w / 2 + 0.2), y + 1.9, wz, 0xffa040); }
      out.spots.push({ x, z: z + d / 2 + 0.9, kind: 'pray', face: 0 });
      break;
    }
    case 'shrouds': { // white cloth hung on lines like shrouds, too many of them, moving
      const n = st.n || 6;
      post(b, x - n * 0.45 - 0.2, y, z, 2.6, 0.04); post(b, x + n * 0.45 + 0.2, y, z, 2.6, 0.04);
      b.box(x - n * 0.45 - 0.2, y + 2.5, z - 0.01, x + n * 0.45 + 0.2, y + 2.52, z + 0.01, 'rope', { color: [0.7, 0.68, 0.6], collide: false });
      for (let i = 0; i < n; i++) out.cloths.push([x - n * 0.45 + 0.45 + i * 0.9, y + 1.45, z, [0.82, 0.8, 0.74]]);
      break;
    }
    case 'candlerail': { // candles stood along a rail or a ledge, every few hand-widths
      const len = st.len || 8, n = Math.round(len / 0.45);
      b.box(x - len / 2, y + 0.95, z - 0.05, x + len / 2, y + 1.0, z + 0.05, 'wood', { color: [0.2, 0.17, 0.14], collide: false });
      for (let i = 0; i < n; i++) { const cx = x - len / 2 + (i + 0.5) * (len / n), h = 0.05 + rng.next() * 0.14; b.box(cx - 0.02, y + 1.0, z - 0.02, cx + 0.02, y + 1.0 + h, z + 0.02, 'tile', { color: [0.85, 0.8, 0.68], collide: false }); if (rng.chance(0.85)) glow(cx, y + 1.04 + h, z, 0xffa850); }
      break;
    }
    case 'handbells': { // little bells hung from a beam: the waves ring them
      post(b, x - 1.5, y, z, 2.4, 0.05); post(b, x + 1.5, y, z, 2.4, 0.05); b.box(x - 1.5, y + 2.35, z - 0.04, x + 1.5, y + 2.42, z + 0.04, 'wood', { color: DARK, collide: false });
      for (let i = 0; i < 7; i++) { const bx = x - 1.3 + i * 0.43; b.box(bx - 0.004, y + 1.9, z - 0.004, bx + 0.004, y + 2.35, z + 0.004, 'rope', { color: [0.4, 0.38, 0.3], collide: false }); b.box(bx - 0.06, y + 1.78, z - 0.06, bx + 0.06, y + 1.92, z + 0.06, 'metal', { color: [0.55, 0.45, 0.25], collide: false }); }
      out.sounds.push({ type: 'handbells', x, y: y + 2, z });
      break;
    }
    case 'emptychair': { // a table set for one, and a chair nobody sits in
      b.box(x - 0.45, y + 0.72, z - 0.35, x + 0.45, y + 0.76, z + 0.35, 'wood', { color: [0.3, 0.22, 0.15] }); post(b, x, y, z, 0.72, 0.05);
      b.box(x - 0.15, y + 0.76, z - 0.12, x + 0.15, y + 0.78, z + 0.12, 'tile', { color: [0.85, 0.83, 0.78], collide: false });   // the plate
      b.box(x + 0.55, y, z - 0.2, x + 0.95, y + 0.45, z + 0.2, 'wood', { color: [0.25, 0.18, 0.13], collide: false });
      b.box(x + 0.9, y + 0.45, z - 0.2, x + 0.95, y + 1.05, z + 0.2, 'wood', { color: [0.25, 0.18, 0.13], collide: false });
      glow(x - 0.2, y + 0.9, z, 0xffa850);
      out.obstacles.push({ x, z, r: 0.6 });
      break;
    }
    case 'unlitlamp': { post(b, x, y, z, 2.5, 0.05, 'metal', DARK); b.box(x - 0.14, y + 2.2, z - 0.14, x + 0.14, y + 2.55, z + 0.14, 'glass', { color: [0.15, 0.15, 0.14], collide: false }); break; }   // never lit. Nobody says why.
    case 'names': { // names scratched into the planks: rows of short dark strokes, hundreds of them
      for (let r = 0; r < (st.rows || 6); r++) for (let i = 0; i < 9; i++) { if (rng.chance(0.2)) continue; const nx = x - 2 + i * 0.45 + rng.next() * 0.1, nz = z - 1 + r * 0.32; b.boxR(nx, y + 0.003, nz, 0.25 + rng.next() * 0.15, 0.004, 0.025, (rng.next() - 0.5) * 0.15, 'black', { collide: false }); }
      break;
    }
    case 'spiral': { // a spiral carved and limed onto a wall or a deck
      for (let i = 0; i < 40; i++) { const a = i * 0.42, r = 0.05 + i * 0.03; b.boxR(x + Math.cos(a) * r, y + 0.004, z + Math.sin(a) * r, 0.1, 0.004, 0.035, -a, 'tile', { color: [0.78, 0.76, 0.68], collide: false }); }
      break;
    }
    // ======================================================== LOWLIGHT: the smugglers
    case 'tarpalley': { // a tarp-roofed alley: scrap walls each side, a sagging black tarp, a covered lamp
      const len = st.len || 8;
      for (const s of [-1, 1]) { b.box(x - len / 2, y, z + s * 1.2 - 0.05, x + len / 2, y + 2.4, z + s * 1.2 + 0.05, rng.chance(0.5) ? 'container' : 'wood', { color: rng.pick([[0.18, 0.2, 0.22], [0.22, 0.2, 0.18], [0.15, 0.17, 0.2]]) }); }
      for (let i = 0; i < 3; i++) b.boxR(x - len / 3 + i * len / 3, y + 2.5, z, len / 3 + 0.2, 0.03, 2.8, 0, 'canvas', { color: [0.1, 0.11, 0.12], rx: (i % 2 ? 0.07 : -0.07), collide: false });
      glow(x, y + 2.1, z, 0xff8030);
      out.spots.push({ x, z, kind: 'lane' }, { x: x + len / 3, z, kind: 'lookout_low' });
      break;
    }
    case 'falsewall': { // a wall that isn't: a panel set slightly proud, a stash behind it
      b.box(x - 1.5, y, z - 0.05, x + 1.5, y + 2.4, z + 0.05, 'wood', { color: [0.2, 0.19, 0.18] });
      b.box(x - 0.45, y + 0.1, z + 0.05, x + 0.45, y + 1.9, z + 0.08, 'wood', { color: [0.22, 0.2, 0.19], collide: false });
      break;
    }
    case 'ropeladder': { // a rope ladder down the side to a back-door dock
      for (let k = 0; k < 7; k++) b.box(x - 0.25, y - 0.4 - k * 0.3, z - 0.02, x + 0.25, y - 0.37 - k * 0.3, z + 0.02, 'wood', { color: W, collide: false });
      for (const s of [-1, 1]) b.box(x + s * 0.25 - 0.01, y - 2.6, z - 0.01, x + s * 0.25 + 0.01, y + 0.1, z + 0.01, 'rope', { color: [0.4, 0.36, 0.28], collide: false });
      break;
    }
    case 'den': { // a scrap-built den: half container, half planks, a tarp roof, a slot of light
      b.box(x - 1.8, y, z - 1.2, x + 0.2, y + 2.3, z + 1.2, 'container', { color: [0.2, 0.22, 0.25] });
      b.box(x + 0.2, y, z - 1.2, x + 1.8, y + 2.0, z + 1.2, 'wood', { color: [0.25, 0.22, 0.2] });
      b.boxR(x, y + 2.4, z, 4.0, 0.04, 2.8, 0, 'canvas', { color: [0.12, 0.12, 0.13], rx: 0.1, collide: false });
      b.box(x + 0.6, y + 1.2, z + 1.2, x + 1.2, y + 1.3, z + 1.22, 'emissiveWarm', { collide: false }); glow(x + 0.9, y + 1.25, z + 1.35, 0xff8030);
      out.spots.push({ x: x + 1, z: z + 2, kind: 'door' });
      break;
    }
    case 'signalmast': { // the signal mast: a tall pole with a hooded lamp that blinks codes into the fog
      post(b, x, y, z, st.h || 11, 0.1, 'metal', [0.2, 0.21, 0.23]);
      b.box(x - 0.6, y + (st.h || 11) - 1, z - 0.04, x + 0.6, y + (st.h || 11) - 0.9, z + 0.04, 'metal', { color: [0.2, 0.21, 0.23], collide: false });
      b.box(x - 0.2, y + (st.h || 11) - 0.2, z - 0.2, x + 0.2, y + (st.h || 11) + 0.25, z + 0.2, 'black', { collide: false });
      (out.signals ||= []).push({ x, y: y + (st.h || 11), z: z + 0.25 });
      out.obstacles.push({ x, z, r: 0.5 });
      break;
    }
    case 'gangway': { const len = st.len || 6; b.box(x - len / 2, y + 0.02, z - 0.35, x + len / 2, y + 0.08, z + 0.35, 'wood', { color: [0.3, 0.26, 0.22], collide: false }); for (let i = 0; i <= 4; i++) post(b, x - len / 2 + i * len / 4, y, z + 0.4, 1.0, 0.03, 'rope', [0.4, 0.36, 0.28]); break; }
    default: return false;
  }
  return true;
}
