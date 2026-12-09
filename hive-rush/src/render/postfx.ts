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

void main() {
  vec2 uv = outTexCoord;
  vec2 px = floor(uv * uRes);
  vec2 c = uv - 0.5;
  // heat shimmer (Honey Surge)
  if (uShimmer > 0.0) {
    uv.x += sin(uv.y * 48.0 + uTime * 9.0) * 0.004 * uShimmer;
    uv.y += cos(uv.x * 37.0 + uTime * 7.0) * 0.002 * uShimmer;
  }
  // chromatic aberration toward the screen edges (scales with boost)
  vec3 col;
  float r2 = dot(c, c);
  if (uChroma > 0.0) {
    vec2 off = c * r2 * uChroma;
    col.r = texture2D(uMainSampler, uv + off).r;
    col.g = texture2D(uMainSampler, uv).g;
    col.b = texture2D(uMainSampler, uv - off).b;
  } else {
    col = texture2D(uMainSampler, uv).rgb;
  }
  col += texture2D(uBloom, uv).rgb * uBloomAmt;
  // burst of light entering a big space (centre-weighted)
  col += uFlash * (1.0 - r2 * 1.2);
  float dither = bayer4(px);
  // dithered vignette: quantised to 1/6 steps so it reads as pixel-art bands
  if (uVignette > 0.0) {
    float v = clamp(1.0 - r2 * 2.1 * uVignette, 0.0, 1.0);
    v = floor(v * 6.0 + dither) / 6.0;
    col *= mix(0.32, 1.0, v);
  }
  if (uDesat != 0.0) {
    // positive desaturates; negative pushes colour out (Flow saturates the world)
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = clamp(mix(col, vec3(l), uDesat), 0.0, 1.0);
  }
  if (uGold > 0.0) {
    // a golden grade, not a sepia wash: warm the lights, keep the hues and the contrast
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = col * mix(vec3(1.0), vec3(1.16, 1.0, 0.62), uGold) + uGold * vec3(0.10, 0.06, 0.0) * l;
    col = clamp(col, 0.0, 1.0);
  }
  // film grain, applied before quantisation: it only nudges which palette colour a pixel
  // dithers to, so the output stays palette-exact. Static: a per-frame reseed made the
  // palette dither crawl (Run 3 glitch hunt)
  if (uGrain > 0.0) {
    col += (hash(px) - 0.5) * uGrain;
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
    fin.set3fv('uPalette', p.palette);
    this.set1i('uBloom', 1, fin);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, h1.texture!.webGLTexture);
    gl.activeTexture(gl.TEXTURE0);
    this.bindAndDraw(target, undefined, true, true, fin);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    this.lastMs = performance.now() - t0;
  }
}
