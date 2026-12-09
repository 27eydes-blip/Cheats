/**
 * Round 41: is the GPU fast enough to present the frame at 2-3x (the smooth look)?
 *
 * The larger canvas is free for the CPU but multiplies GPU fill. A real GPU does it in well
 * under a millisecond; software WebGL (SwiftShader, llvmpipe: GPU-less machines, VMs, CI
 * runners) draws every fragment on the CPU and drops to ~16 fps. The renderer string is masked
 * on some engines (WebKit reports "Apple GPU" whatever runs it), so time it: a few full-screen
 * passes on a throwaway context, read back one pixel to wait for them.
 */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;
/** ms for the probe above which the GPU counts as slow (a real GPU: ~0.2-2 ms) */
export const GPU_SLOW_MS = 8;

export function probeGpu(): { fast: boolean; ms: number; renderer: string } {
  let renderer = '';
  try {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const gl = c.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) return { fast: false, ms: -1, renderer: 'none' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    if (SOFTWARE.test(renderer)) return { fast: false, ms: -1, renderer };
    const sh = (type: number, src: string): WebGLShader => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
    gl.attachShader(
      p,
      sh(
        gl.FRAGMENT_SHADER,
        'precision mediump float;uniform float t;void main(){float a=0.;for(int i=0;i<12;i++){a+=sin(gl_FragCoord.x*.013+float(i)+t)*cos(gl_FragCoord.y*.011-float(i));}gl_FragColor=vec4(a,a*.5,t,1.);}',
      ),
    );
    gl.linkProgram(p);
    gl.useProgram(p);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const u = gl.getUniformLocation(p, 't');
    const px = new Uint8Array(4);
    const run = (n: number): number => {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        gl.uniform1f(u, i * 0.1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return performance.now() - t0;
    };
    run(1); // compile and warm up, untimed
    const ms = run(4);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { fast: ms < GPU_SLOW_MS, ms, renderer };
  } catch {
    return { fast: false, ms: -1, renderer };
  }
}
