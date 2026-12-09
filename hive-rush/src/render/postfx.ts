/**
 * Post-FX on the low-res target (WebGL). Passes:
 *   1. bright  - threshold the frame into a half-size target
 *   2. blurH   - 9-tap gaussian, horizontal
 *   3. blurV   - 9-tap gaussian, vertical
 *   4. final   - heat shimmer, chromatic edge aberration, bloom add, dithered vignette,
 *                4x4 Bayer dither + per-zone 32-colour palette quantisation, film grain
 * Every effect has a uniform switch so Settings can turn it off (reduced-effects mode).
 */
import Phaser from 'phaser';

const BRIGHT = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform float uThreshold;
uniform vec2 uTexel;
varying vec2 outTexCoord;
vec3 tap(vec2 o) {
  vec3 c = texture2D(uMainSampler, outTexCoord + o * uTexel).rgb;
  float l = max(c.r, max(c.g, c.b));
  return c * smoothstep(uThreshold, 1.0, l);
}
void main() {
  // a 2x2 box of thresholded taps per half-res texel: a single bright pixel always lands in
  // exactly one box, so small sparks bloom steadily instead of blinking as they move
  vec3 c = tap(vec2(-0.5, -0.5)) + tap(vec2(0.5, -0.5)) + tap(vec2(-0.5, 0.5)) + tap(vec2(0.5, 0.5));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

const BLUR = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uDir;
varying vec2 outTexCoord;
void main() {
  vec3 s = texture2D(uMainSampler, outTexCoord).rgb * 0.2270270270;
  s += texture2D(uMainSampler, outTexCoord + uDir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(uMainSampler, outTexCoord - uDir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(uMainSampler, outTexCoord + uDir * 3.2307692308).rgb * 0.0702702703;
  s += texture2D(uMainSampler, outTexCoord - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(s, 1.0);
}`;

const FINAL = `
precision highp float;
uniform sampler2D uMainSampler;
uniform sampler2D uBloom;
uniform sampler2D uSrc;
uniform vec2 uSrcTexel;
uniform float uSmooth;
uniform vec2 uRes;
uniform float uTime;
uniform float uBloomAmt;
uniform float uChroma;
uniform float uShimmer;
uniform float uVignette;
uniform float uQuant;
uniform float uGrain;
uniform float uDesat;
uniform float uGold;
uniform float uSpeed;
uniform float uGrade;
uniform float uRays;
uniform vec2 uSun;
uniform vec3 uFlash;
uniform vec3 uPalette[32];
varying vec2 outTexCoord;

float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  float x = q.x, y = q.y;
  float v;
  if (y < 0.5) v = x < 0.5 ? 0.0 : x < 1.5 ? 8.0 : x < 2.5 ? 2.0 : 10.0;
  else if (y < 1.5) v = x < 0.5 ? 12.0 : x < 1.5 ? 4.0 : x < 2.5 ? 14.0 : 6.0;
  else if (y < 2.5) v = x < 0.5 ? 3.0 : x < 1.5 ? 11.0 : x < 2.5 ? 1.0 : 9.0;
  else v = x < 0.5 ? 15.0 : x < 1.5 ? 7.0 : x < 2.5 ? 13.0 : 5.0;
  return (v + 0.5) / 16.0;
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// the low-res frame, read bilinear (texture coordinates run top-down in it, bottom-up here)
vec3 src(vec2 uv) { return texture2D(uSrc, vec2(uv.x, 1.0 - uv.y)).rgb; }

// FXAA (the compact PC variant) on the low-res frame, evaluated at the output pixel: the stair
// steps of the CPU raster's polygon edges become smooth slopes, then a light unsharp mask keeps
// the picture crisp instead of soft
vec3 smoothSample(vec2 uv) {
  vec2 t = uSrcTexel;
  vec3 nw = src(uv + vec2(-1.0, -1.0) * t);
  vec3 ne = src(uv + vec2(1.0, -1.0) * t);
  vec3 sw = src(uv + vec2(-1.0, 1.0) * t);
  vec3 se = src(uv + vec2(1.0, 1.0) * t);
  vec3 m = src(uv);
  float lNW = luma(nw), lNE = luma(ne), lSW = luma(sw), lSE = luma(se), lM = luma(m);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir * rcp, -4.0, 4.0) * t;
  vec3 a = 0.5 * (src(uv + dir * (1.0 / 3.0 - 0.5)) + src(uv + dir * (2.0 / 3.0 - 0.5)));
  vec3 b = a * 0.5 + 0.25 * (src(uv - dir * 0.5) + src(uv + dir * 0.5));
  float lB = luma(b);
  vec3 aa = (lB < lMin || lB > lMax) ? a : b;
  // sharpen against the 4-tap ring, weakest on the edges FXAA just softened
  float edge = smoothstep(0.04, 0.2, lMax - lMin);
  vec3 ring = (nw + ne + sw + se) * 0.25;
  return max(aa + (aa - ring) * 0.25 * (1.0 - edge), 0.0);
}

void main() {
  vec2 uv = outTexCoord;
  vec2 px = floor(uv * uRes);
  vec2 c = uv - 0.5;
  // heat shimmer (Honey Surge)
  if (uShimmer > 0.0) {
    uv.x += sin(uv.y * 48.0 + uTime * 9.0) * 0.004 * uShimmer;
    uv.y += cos(uv.x * 37.0 + uTime * 7.0) * 0.002 * uShimmer;
  }
  vec3 col;
  float r2 = dot(c, c);
  if (uSmooth > 0.0) {
    col = smoothSample(uv);
    // speed blur: the frame streaks toward the vanishing point at the screen edges, more on boost
    if (uSpeed > 0.0) {
      vec3 acc = vec3(0.0);
      for (int i = 1; i <= 5; i++) acc += src(uv - c * float(i) * 0.014 * uSpeed);
      col = mix(col, acc * 0.2, smoothstep(0.03, 0.22, r2) * 0.85);
    }
  } else if (uChroma > 0.0) {
    vec2 off = c * r2 * uChroma;
    col.r = texture2D(uMainSampler, uv + off).r;
    col.g = texture2D(uMainSampler, uv).g;
    col.b = texture2D(uMainSampler, uv - off).b;
  } else {
    col = texture2D(uMainSampler, uv).rgb;
  }
  col += texture2D(uBloom, uv).rgb * uBloomAmt;
  if (uRays > 0.0) {
    // light shafts: march the bloom (the bright parts, blurred) toward the light at the end of
    // the tunnel, so glow pours out of it in rays; and a soft anamorphic streak on highlights
    vec2 d = (uv - uSun) * 0.055;
    vec2 q = uv;
    vec3 rays = vec3(0.0);
    float w = 1.0;
    for (int i = 0; i < 10; i++) {
      q -= d;
      rays += texture2D(uBloom, q).rgb * w;
      w *= 0.86;
    }
    vec3 streak = vec3(0.0);
    for (int i = 1; i <= 4; i++) {
      float o = float(i) * 0.035;
      streak += (texture2D(uBloom, uv + vec2(o, 0.0)).rgb + texture2D(uBloom, uv - vec2(o, 0.0)).rgb) * (1.0 - float(i) * 0.2);
    }
    col += rays * 0.075 * uRays * vec3(1.0, 0.9, 0.7) + streak * 0.05 * uRays * vec3(1.0, 0.78, 0.45);
  }
  // burst of light entering a big space (centre-weighted)
  col += uFlash * (1.0 - r2 * 1.2);
  float dither = bayer4(px);
  if (uVignette > 0.0) {
    if (uGrade > 0.0) {
      // a lens falloff: smooth, a touch stronger in the corners
      float v = clamp(1.0 - r2 * 1.5 * uVignette, 0.0, 1.0);
      col *= mix(0.38, 1.0, v * v * (3.0 - 2.0 * v));
    } else {
      // dithered vignette: quantised to 1/6 steps so it reads as pixel-art bands
      float v = clamp(1.0 - r2 * 2.1 * uVignette, 0.0, 1.0);
      v = floor(v * 6.0 + dither) / 6.0;
      col *= mix(0.32, 1.0, v);
    }
  }
  if (uGrade > 0.0) {
    // filmic grade, hue-preserving: an S-curve on luminance (deeper shadows), a soft film
    // shoulder on the brightest channel instead of a flat clip, a little more colour, and a
    // faint cool-shadow / warm-light split
    vec3 g = max(col, 0.0);
    float l = max(luma(g), 1e-3);
    float lc = l < 1.0 ? l * l * (3.0 - 2.0 * l) : l;
    g *= mix(1.0, lc / l, 0.4);
    float m = max(g.r, max(g.g, g.b));
    if (m > 0.8) g *= (0.8 + 0.2 * (1.0 - exp(-(m - 0.8) * 5.0))) / m;
    float l2 = luma(g);
    g = mix(vec3(l2), g, 1.1);
    g += vec3(-0.01, 0.0, 0.014) * (1.0 - l2) * (1.0 - l2) + vec3(0.012, 0.004, -0.012) * l2 * l2;
    col = mix(col, clamp(g, 0.0, 1.0), uGrade);
  }
  if (uDesat != 0.0) {
    // positive desaturates; negative pushes colour out (Flow saturates the world)
    float l = luma(col);
    col = clamp(mix(col, vec3(l), uDesat), 0.0, 1.0);
  }
  if (uGold > 0.0) {
    // a golden grade, not a sepia wash: warm the lights, keep the hues and the contrast
    float l = luma(col);
    col = col * mix(vec3(1.0), vec3(1.16, 1.0, 0.62), uGold) + uGold * vec3(0.10, 0.06, 0.0) * l;
    col = clamp(col, 0.0, 1.0);
  }
  // film grain: on the smooth look a fine per-frame grain (it also hides 8-bit banding in the
  // sky); on the pixel look a static one, applied before quantisation
  if (uGrain > 0.0) {
    float n = uGrade > 0.0 ? hash(px + fract(uTime * 7.31) * 97.0) : hash(px);
    col += (n - 0.5) * uGrain;
  }
  // palette quantisation with ordered dither
  if (uQuant > 0.0) {
    vec3 q = col + (dither - 0.5) * 0.06;
    float best = 1e9;
    vec3 pick = col;
    for (int i = 0; i < 32; i++) {
      vec3 d = q - uPalette[i];
      float e = dot(d, d * vec3(0.30, 0.59, 0.11));
      if (e < best) { best = e; pick = uPalette[i]; }
    }
    col = mix(col, pick, uQuant);
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export interface PostParams {
  time: number;
  bloom: number;
  chroma: number;
  shimmer: number;
  vignette: number;
  quant: number;
  grain: number;
  desat: number;
  gold: number;
  /** smooth presentation (FXAA + filtered upscale from the frame texture); 0 = the pixel look */
  smooth: number;
  /** radial speed blur strength (0..1), smooth look only */
  speed: number;
  /** filmic grade amount (0..1) */
  grade: number;
  /** light shafts and lens streaks (0..1), smooth look only */
  rays: number;
  /** where the shafts come from (uv, y down) */
  sun: [number, number];
  /** additive flash colour, premultiplied by its strength (0..1 rgb) */
  flash: [number, number, number];
  palette: Float32Array;
}

export class HivePostFX extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  static readonly KEY = 'HivePostFX';
  params: PostParams = {
    time: 0,
    bloom: 0.85,
    chroma: 0,
    shimmer: 0,
    vignette: 1,
    quant: 1,
    grain: 0.02,
    desat: 0,
    gold: 0,
    smooth: 0,
    speed: 0,
    grade: 0,
    rays: 0,
    sun: [0.5, 0.45],
    flash: [0, 0, 0],
    palette: new Float32Array(96),
  };
  /** CPU time (ms) spent issuing the post passes last frame */
  lastMs = 0;

  constructor(game: Phaser.Game) {
    super({
      game,
      name: HivePostFX.KEY,
      shaders: [
        { name: 'bright', fragShader: BRIGHT },
        { name: 'blur', fragShader: BLUR },
        { name: 'final', fragShader: FINAL },
      ],
    });
  }

  /** the WebGL texture of the game object this pipeline draws (the low-res frame) */
  private frameTexture(): { gl: WebGLTexture; width: number; height: number } | null {
    const go = this.gameObject as unknown as { texture?: Phaser.Textures.Texture } | undefined;
    const glt = go?.texture?.source[0]?.glTexture as unknown as { webGLTexture: WebGLTexture | null; width: number; height: number } | null | undefined;
    if (!glt?.webGLTexture) return null;
    return { gl: glt.webGLTexture, width: glt.width, height: glt.height };
  }

  override onDraw(target: Phaser.Renderer.WebGL.RenderTarget): void {
    const t0 = performance.now();
    const gl = this.gl;
    const [bright, blur, fin] = this.shaders as [
      Phaser.Renderer.WebGL.WebGLShader,
      Phaser.Renderer.WebGL.WebGLShader,
      Phaser.Renderer.WebGL.WebGLShader,
    ];
    const p = this.params;
    const h1 = this.halfFrame1;
    const h2 = this.halfFrame2;
    const useBloom = p.bloom > 0;
    if (useBloom) {
      this.set1f('uThreshold', 0.72, bright);
      this.set2f('uTexel', 1 / target.width, 1 / target.height, bright);
      this.bindAndDraw(target, h1, true, true, bright);
      this.set2f('uDir', 1 / h1.width, 0, blur);
      this.bindAndDraw(h1, h2, true, true, blur);
      this.set2f('uDir', 0, 1 / h1.height, blur);
      this.bindAndDraw(h2, h1, true, true, blur);
    }
    this.set2f('uRes', target.width, target.height, fin);
    this.set1f('uTime', p.time, fin);
    this.set1f('uBloomAmt', useBloom ? p.bloom : 0, fin);
    this.set1f('uChroma', p.chroma, fin);
    this.set1f('uShimmer', p.shimmer, fin);
    this.set1f('uVignette', p.vignette, fin);
    this.set1f('uQuant', p.quant, fin);
    this.set1f('uGrain', p.grain, fin);
    this.set1f('uDesat', p.desat, fin);
    this.set1f('uGold', p.gold, fin);
    this.set3f('uFlash', p.flash[0], p.flash[1], p.flash[2], fin);
    this.set1f('uSpeed', p.speed, fin);
    this.set1f('uGrade', p.grade, fin);
    this.set1f('uRays', useBloom ? p.rays : 0, fin);
    // render targets run bottom-up: flip the light's y
    this.set2f('uSun', p.sun[0], 1 - p.sun[1], fin);
    // the frame texture itself, for the smoothing upscale (unit 2)
    const srcTex = p.smooth > 0 ? this.frameTexture() : null;
    this.set1f('uSmooth', srcTex ? 1 : 0, fin);
    if (srcTex) {
      this.set1i('uSrc', 2, fin);
      this.set2f('uSrcTexel', 1 / srcTex.width, 1 / srcTex.height, fin);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, srcTex.gl);
    }
    fin.set3fv('uPalette', p.palette);
    this.set1i('uBloom', 1, fin);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, h1.texture!.webGLTexture);
    gl.activeTexture(gl.TEXTURE0);
    this.bindAndDraw(target, undefined, true, true, fin);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (srcTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    this.lastMs = performance.now() - t0;
  }
}
