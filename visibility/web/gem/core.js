// The hero gem: a round brilliant cut (57 facets plus a 16-panel girdle) in Three.js.
// Runs inside a Web Worker on an OffscreenCanvas (gem/worker.js), and in a plain page when the
// static still image is generated (scripts/gem-still.mjs), so it never touches the DOM.
// Only the Three.js modules used here are imported, so the bundle stays as small as Three allows.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Points, BufferGeometry, Float32BufferAttribute,
  MeshPhysicalMaterial, MeshBasicMaterial, ShaderMaterial, SphereGeometry, CanvasTexture, Color, Vector3,
  PMREMGenerator, EquirectangularReflectionMapping, SRGBColorSpace, BackSide, AdditiveBlending,
  ACESFilmicToneMapping, DirectionalLight, RepeatWrapping,
} from 'three';

// ---------- geometry ----------
// Proportions follow a classic ideal cut: table 55 %, crown angle about 34.5°, pavilion angle 40.8°.
export function brilliantGeometry() {
  const TAU = Math.PI * 2, g = 0.025, rt = 0.55, yt = g + (1 - rt) * Math.tan(34.5 * Math.PI / 180);
  const yc = -g - Math.tan(40.8 * Math.PI / 180);
  const at = (r, a, y) => new Vector3(r * Math.cos(a), y, r * Math.sin(a));
  const half = Math.PI / 8, c8 = Math.cos(half);
  const G = [], Gb = [], T = [], S = [], P = [];
  for (let k = 0; k < 16; k++) { G.push(at(1, k * TAU / 16, g)); Gb.push(at(1, k * TAU / 16, -g)); }
  // star points: half way down the crown; placed so every bezel kite is exactly flat
  const rsm = rt + 0.5 * (1 - rt), rs = rsm / c8, ys = yt + (rsm - rt) * (g - yt) / (1 - rt);
  // lower girdle points: 78 % of the way to the culet; again placed so the pavilion kites are flat
  const rpm = 0.78, rp = rpm / c8, yp = yc + rpm * (-g - yc);
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    T.push(at(rt, a, yt)); S.push(at(rs, a + half, ys)); P.push(at(rp, a + half, yp));
  }
  const C = new Vector3(0, yc, 0), top = new Vector3(0, yt, 0);
  const tris = [];
  const tri = (a, b, c) => tris.push([a, b, c]);
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  for (let i = 0; i < 8; i++) tri(top, T[i], T[(i + 1) % 8]); // table (a fan of 8, one flat facet)
  for (let i = 0; i < 8; i++) {
    const n = (i + 1) % 8, p = (i + 7) % 8;
    tri(T[i], T[n], S[i]); // star
    quad(T[i], S[p], G[2 * i], S[i]); // bezel kite
    tri(S[i], G[2 * i], G[2 * i + 1]); tri(S[i], G[2 * i + 1], G[(2 * i + 2) % 16]); // upper girdle
    quad(C, P[p], Gb[2 * i], P[i]); // pavilion main
    tri(P[i], Gb[2 * i], Gb[2 * i + 1]); tri(P[i], Gb[2 * i + 1], Gb[(2 * i + 2) % 16]); // lower girdle
  }
  for (let k = 0; k < 16; k++) quad(G[k], Gb[k], Gb[(k + 1) % 16], G[(k + 1) % 16]); // girdle band
  // wind every triangle outward, so flat normals point out of the stone
  const mid = new Vector3(0, (yt + yc) / 2, 0), e1 = new Vector3(), e2 = new Vector3(), nrm = new Vector3(), cen = new Vector3();
  const pos = [];
  for (let [a, b, c] of tris) {
    nrm.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
    cen.copy(a).add(b).add(c).divideScalar(3).sub(mid);
    if (nrm.dot(cen) < 0) [b, c] = [c, b];
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals(); // non-indexed: one normal per facet, so every edge stays sharp
  geo.translate(0, -(yt + yc) / 2, 0);
  return { geo, sparkleAt: [...T, ...G.filter((_, k) => k % 2 === 0)].map((v) => v.clone().setY(v.y - (yt + yc) / 2)) };
}

// ---------- the light the gem sees: a small generated studio, no image download ----------
function studio(make) {
  const W = 512, H = 256;
  const cv = make(W, H), x = cv.getContext('2d');
  // a contrasty studio: bright ice sky, a dark floor, and sharp soft boxes. Contrast is what makes
  // facets flash; an even, milky light makes any stone look like plastic.
  const sky = x.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#f4f9ff'); sky.addColorStop(0.22, '#9cc4ff'); sky.addColorStop(0.4, '#1d4fe0');
  sky.addColorStop(0.55, '#0b2a7a'); sky.addColorStop(1, '#050d26');
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  const box = (cx, cy, w, h, col, soft = 0.35) => {
    const gr = x.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(soft, col); gr.addColorStop(1 - soft, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(cx - w / 2, cy - h / 2, w, h);
  };
  // dark bands between the lights, then the lights themselves
  for (const cx of [40, 150, 290, 420]) box(cx, 70, 46, 120, 'rgba(3,9,30,.85)');
  box(95, 64, 34, 70, '#ffffff', 0.2); box(222, 52, 70, 26, '#ffffff', 0.2); box(352, 80, 30, 90, '#ffffff', 0.2);
  box(470, 56, 28, 60, '#ffffff', 0.2); box(10, 100, 20, 40, '#ffffff', 0.2);
  box(160, 128, 26, 34, '#22d3ee', 0.25); box(300, 136, 46, 20, '#38e1ff', 0.25); box(440, 140, 30, 26, '#5b8cff', 0.25);
  box(60, 150, 34, 16, '#2563ff', 0.25); box(256, 170, 120, 10, '#22d3ee', 0.3);
  box(120, 190, 40, 30, '#e6f4ff', 0.2); box(380, 200, 50, 24, '#ffffff', 0.2); box(220, 215, 30, 40, '#9fd8ff', 0.2);
  const t = new CanvasTexture(cv);
  t.mapping = EquirectangularReflectionMapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

// What the stone refracts: a busy pattern of ice, white, cyan and deep blue bars around the horizon.
// Each facet bends a different patch of it into view, which is what gives a cut stone its
// kaleidoscope look; dispersion then splits the sharp light/dark edges into faint rainbows.
function backdropTexture(make) {
  const W = 512, H = 256, cv = make(W, H), x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#e6f1ff'); g.addColorStop(0.3, '#4f82f0'); g.addColorStop(0.46, '#0c2466'); g.addColorStop(1, '#02060f');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cols = ['#ffffff', '#ffffff', '#e8f4ff', '#22d3ee', '#5b8cff', '#0a1a4a', '#020611', '#ffffff', '#bfe3ff'];
  for (let i = 0; i < 150; i++) {
    x.fillStyle = cols[Math.floor(rnd() * cols.length)];
    x.globalAlpha = 0.55 + rnd() * 0.45;
    const w = 6 + rnd() * 30, h = 6 + rnd() * 50;
    x.fillRect(rnd() * W, 40 + rnd() * (H - 80), w, h);
  }
  x.globalAlpha = 1;
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(7, 3); // the stone sees only a small patch of the sphere: repeat so the bars stay dense
  return t;
}

const SPARKLE_VS = `attribute float phase; uniform float time; uniform float size; varying float vA;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float s = sin(time * 1.7 + phase); vA = pow(max(s, 0.0), 14.0);
  gl_PointSize = size * (0.35 + vA) / -mv.z; gl_Position = projectionMatrix * mv; }`;
const SPARKLE_FS = `varying float vA;
void main() { vec2 p = gl_PointCoord - 0.5; float d = length(p);
  float star = max(0.0, 1.0 - abs(p.x) * 9.0 - abs(p.y) * 1.2) + max(0.0, 1.0 - abs(p.y) * 9.0 - abs(p.x) * 1.2);
  float core = smoothstep(0.5, 0.0, d);
  float a = (star * 0.9 + core * core * 0.8) * vA; if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.85, 0.97, 1.0) * a, a); }`;

// ---------- the scene ----------
// opts: { canvas, width, height, dpr, makeCanvas(w, h) -> 2D canvas, still: render one fixed pose }
export async function createGem(opts) {
  const { canvas, makeCanvas } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.still });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0.5, 5.9);
  camera.lookAt(0, -0.42, 0);

  const env = studio(makeCanvas);
  const pmrem = new PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(env).texture;
  pmrem.dispose();
  scene.environment = envMap;

  // What the light bends through: drawn only into the transmission buffer (the colorWrite switch
  // below), so the canvas itself stays transparent over the page.
  const backdrop = new Mesh(new SphereGeometry(12, 32, 16), new MeshBasicMaterial({ map: backdropTexture(makeCanvas), side: BackSide, depthWrite: false }));
  backdrop.onBeforeRender = (r) => { backdrop.material.colorWrite = r.getRenderTarget() !== null; };
  scene.add(backdrop);

  const { geo, sparkleAt } = brilliantGeometry();
  const mat = new MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0, transmission: 1, ior: 2.4, thickness: 3.2,
    dispersion: 0.45, clearcoat: 1, clearcoatRoughness: 0, specularIntensity: 1,
    attenuationColor: new Color('#b8dcff'), attenuationDistance: 5, envMapIntensity: 1.9,
  });
  const gem = new Group();
  const stone = new Mesh(geo, mat);
  gem.add(stone);

  // sparkles on facet corners: each one twinkles about once every 3.7 s, never a strobe
  const sg = new BufferGeometry();
  sg.setAttribute('position', new Float32BufferAttribute(sparkleAt.flatMap((v) => [v.x * 1.01, v.y + 0.01, v.z * 1.01]), 3));
  sg.setAttribute('phase', new Float32BufferAttribute(sparkleAt.map((_, i) => (i * 2.399) % (Math.PI * 2)), 1));
  const smat = new ShaderMaterial({ vertexShader: SPARKLE_VS, fragmentShader: SPARKLE_FS, uniforms: { time: { value: 0 }, size: { value: 60 } }, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const sparkles = new Points(sg, smat);
  gem.add(sparkles);
  scene.add(gem);

  // faint reflection below: the same stone, mirrored, in a cheap glassy material that fades out
  const rmat = new MeshPhysicalMaterial({ color: 0x9cc7ff, metalness: 0.9, roughness: 0.08, envMapIntensity: 1.2, transparent: true, opacity: 0.16, depthWrite: false });
  rmat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFadeY;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFadeY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFadeY;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor *= smoothstep(-1.6, -0.85, vFadeY);');
  };
  const mirror = new Mesh(geo, rmat);
  mirror.scale.y = -1;
  const reflection = new Group();
  reflection.add(mirror);
  reflection.position.y = -1.5;
  scene.add(reflection);

  // the moving light that sweeps across the facets
  const sweep = new DirectionalLight(0xffffff, 2.2);
  scene.add(sweep);

  const BASE_X = 0.3;
  gem.rotation.x = BASE_X;

  let w = 1, h = 1, dpr = 1;
  const resize = (W, H, D) => {
    w = W; h = H; dpr = D;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    smat.uniforms.size.value = 90 * h * dpr / 480;
  };
  resize(opts.width, opts.height, opts.dpr || 1);
  await renderer.compileAsync(scene, camera);

  // state for the spring tilt toward the pointer
  const tilt = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
  const pose = (t, dt) => {
    // springs: stiff enough to follow, damped so it never wobbles
    const k = 38, d = 9.5;
    tilt.vx += ((tilt.tx - tilt.x) * k - tilt.vx * d) * dt; tilt.x += tilt.vx * dt;
    tilt.vy += ((tilt.ty - tilt.y) * k - tilt.vy * d) * dt; tilt.y += tilt.vy * dt;
    const spin = t * 0.32;
    gem.rotation.set(BASE_X + tilt.y * 0.28, spin + tilt.x * 0.5, tilt.x * -0.06);
    gem.position.y = Math.sin(t * 0.95) * 0.07;
    reflection.rotation.set(-gem.rotation.x, gem.rotation.y, -gem.rotation.z);
    reflection.position.y = -1.5 - gem.position.y;
    const a = t * 0.55;
    sweep.position.set(Math.cos(a) * 4, 2.5 + Math.sin(a * 0.7), Math.sin(a) * 4 + 2);
    scene.environmentRotation.y = t * 0.12;
    smat.uniforms.time.value = t;
  };

  return {
    resize,
    pointer(x, y) { tilt.tx = x; tilt.ty = y; },
    // intro: 0 at the start, 1 when settled. Drives the soft burst of light as the gem appears.
    render(t, dt, intro = 1) {
      pose(t, Math.min(dt, 0.05));
      const burst = 1 - intro;
      mat.envMapIntensity = 1.9 + burst * burst * 3.5;
      const s = 0.9 + 0.1 * (1 - burst * burst * burst);
      gem.scale.setScalar(s);
      renderer.render(scene, camera);
    },
    get pixelRatio() { return dpr; },
    dispose() { renderer.dispose(); geo.dispose(); },
  };
}

// The pose of the static still image (scripts/gem-still.mjs). The live gem starts from the same
// moment, so the crossfade from image to 3D lines up.
export const STILL_T = 0.6;
export const ASPECT = 1.2; // canvas height / width: room for the reflection under the stone
