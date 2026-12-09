/* Gleyde hero: real-time "liquid gold silk" rendered with WebGL2.
   Decorative only (aria-hidden). Safe by design:
   - external file, no libraries, no network requests, no eval (strict CSP stays intact)
   - renders at the screen's own sharpness (up to 2x device pixels, so 4K/Retina stay crisp),
     with an adaptive quality budget so slower devices drop resolution instead of stuttering
   - pauses when the hero is off-screen or the tab is hidden
   - reduced motion: one still frame, no animation
   - no WebGL2, or software-only rendering: does nothing; the CSS look stays as it is */
(() => {
  "use strict";
  const hero = document.querySelector(".hero");
  if (!hero || !("WebGL2RenderingContext" in window)) return;

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const forced = /(?:^|[?&])gl=1(?:&|$)/.test(window.location.search); // preview/testing only

  const canvas = document.createElement("canvas");
  canvas.className = "hero-gl";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return;

  // Skip software renderers (no real GPU): they'd make the page slow instead of beautiful.
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
  if (!forced && /swiftshader|llvmpipe|software|basic render/i.test(renderer)) return;

  const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

  const FRAG = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_light;   // 0..1, follows the pointer
out vec4 o;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}
// Domain-warped noise: reads as slow, folding silk.
float field(vec2 p, float t) {
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.035)), fbm(p + vec2(5.2, 1.3) - t * 0.03));
  vec2 r = vec2(fbm(p + 3.0 * q + vec2(1.7, 9.2) + t * 0.045), fbm(p + 3.0 * q + vec2(8.3, 2.8) - t * 0.04));
  return fbm(p + 2.4 * r);
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y * 0.85;
  float t = u_time;
  float e = 0.004;
  float h  = field(p, t);
  float hx = field(p + vec2(e, 0.0), t);
  float hy = field(p + vec2(0.0, e), t);
  vec3 n = normalize(vec3((h - hx) / e * 0.075, (h - hy) / e * 0.075, 1.0));

  vec3 L = normalize(vec3(u_light.x * 2.0 - 1.0, u_light.y * 2.0 - 1.0, 0.85));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float diff = max(dot(n, L), 0.0);
  float spec = pow(max(dot(n, H), 0.0), 48.0);
  float sheen = pow(1.0 - max(n.z, 0.0), 2.0);

  vec3 gold  = vec3(0.86, 0.70, 0.43);
  vec3 deep  = vec3(0.30, 0.21, 0.09);
  vec3 col = deep * diff * smoothstep(0.25, 0.85, h) * 0.55
           + gold * spec * 1.1
           + vec3(1.0, 0.92, 0.74) * pow(spec, 4.0) * 0.6
           + gold * sheen * 0.18;

  // Keep the headline side calm and fade the edges into the page.
  float side = mix(0.12, 1.0, smoothstep(0.30, 0.78, uv.x));
  float vert = smoothstep(0.0, 0.22, uv.y) * smoothstep(1.0, 0.78, uv.y);
  float vign = 1.0 - 0.55 * length((uv - vec2(0.7, 0.5)) * vec2(0.9, 1.2));
  col *= side * vert * clamp(vign, 0.0, 1.0);

  vec3 bg = vec3(0.043, 0.043, 0.047);
  o = vec4(bg + col, 1.0);
}`;

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uRes = gl.getUniformLocation(prog, "u_res");
  const uTime = gl.getUniformLocation(prog, "u_time");
  const uLight = gl.getUniformLocation(prog, "u_light");

  hero.prepend(canvas);
  hero.classList.add("has-gl");

  // Resolution: the screen's own density (max 2x), times an adaptive quality factor,
  // within a pixel budget. The silk is smooth, so a lower internal size upscales cleanly.
  const MAX_PIXELS = 2_400_000;
  let quality = window.matchMedia("(max-width: 720px)").matches ? 0.5 : 0.7;
  function resize() {
    const r = hero.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.max(1, Math.round(r.width * dpr * quality));
    let h = Math.max(1, Math.round(r.height * dpr * quality));
    const over = (w * h) / MAX_PIXELS;
    if (over > 1) {
      w = Math.round(w / Math.sqrt(over));
      h = Math.round(h / Math.sqrt(over));
    }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform2f(uRes, w, h);
  }

  const light = { x: 0.78, y: 0.72, tx: 0.78, ty: 0.72 };
  window.addEventListener("pointermove", (e) => {
    light.tx = e.clientX / window.innerWidth;
    light.ty = 1 - e.clientY / window.innerHeight;
  }, { passive: true });

  function draw(t) {
    light.x += (light.tx - light.x) * 0.04;
    light.y += (light.ty - light.y) * 0.04;
    gl.uniform1f(uTime, t);
    gl.uniform2f(uLight, light.x, light.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize();
  window.addEventListener("resize", resize, { passive: true });

  if (reduce) {
    draw(14);
    canvas.classList.add("is-ready");
    return;
  }

  let visible = true;
  let running = false;
  const start = performance.now();
  let last = start;
  let slow = 0;
  function frame(now) {
    running = false;
    if (!visible || document.hidden) return;
    const dt = now - last;
    last = now;
    // Adaptive quality: if frames are slow, render fewer pixels rather than stutter.
    slow = dt > 30 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 20 && quality > 0.3) {
      quality *= 0.8;
      slow = 0;
      resize();
    }
    draw((now - start) / 1000);
    schedule();
  }
  function schedule() {
    if (!running) {
      running = true;
      requestAnimationFrame(frame);
    }
  }
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) schedule();
  }).observe(hero);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      last = performance.now();
      schedule();
    }
  });
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    visible = false;
    canvas.remove();
    hero.classList.remove("has-gl");
  });

  draw(0);
  requestAnimationFrame(() => canvas.classList.add("is-ready"));
  schedule();
})();
