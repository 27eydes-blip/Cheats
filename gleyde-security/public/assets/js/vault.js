/* Molten gold: a real-time WebGL2 scene behind the home page scroll story.
   As the story moves from Exposed to Protected, the gold slows and brightens.

   Decorative only: every word of the story is real HTML in the page, and a static warm
   glow shows wherever this doesn't run (no WebGL, software rendering, or no JavaScript).
   - Starts after the page has loaded and the browser is idle, so the headline is never delayed.
   - Pauses when the story is off-screen or the tab is hidden.
   - Adapts resolution to keep frames fast; draws still frames only with reduced motion.
   - Light follows the mouse, or your finger on a touch screen. */
(() => {
  "use strict";
  const story = document.querySelector(".story");
  const stage = story && story.querySelector(".story-stage");
  if (!stage) return;
  const rail = [...story.querySelectorAll(".story-rail li")];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  const FS = `#version 300 es
precision highp float;
uniform vec2 R;uniform float T;uniform vec2 M;uniform float P;
out vec4 o;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
// Molten gold: the original gleyde.com silk, rebuilt as liquid metal. A slow,
// domain-warped height field makes thick rolling folds; a studio (warm dome, key
// softbox nudged by the pointer, two strip lights, a warm floor bounce) is reflected
// off it with gold Fresnel; valleys are occluded; ACES tone map like a photograph.
// quintic-interpolated noise: smooth second derivatives, so reflections have no grid seams
float n5(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float fbm(vec2 p,int oc){float v=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){if(i>=oc)break;v+=a*n5(p);p=m*p;a*=.5;}return v;}
float goo(vec2 p,float t){
  vec2 q=vec2(fbm(p+vec2(0.,t*.06),3),fbm(p+vec2(5.2,1.3)-t*.05,3));
  vec2 r=vec2(fbm(p+3.2*q+vec2(1.7,9.2)+t*.07,3),fbm(p+3.2*q+vec2(8.3,2.8)-t*.06,3));
  return fbm(p+2.6*r,3);}
vec3 studio(vec3 r,vec2 lu){
  // warm dome so the body of the gold glows amber instead of going black
  vec3 c=mix(vec3(.16,.075,.02),vec3(.03,.022,.016),smoothstep(-.9,.9,r.y));
  c*=.6+.4*smoothstep(-1.,1.,r.x);
  vec2 k=r.xy-vec2(.62+.3*(lu.x-.5),.42+.22*(lu.y-.5)); // the pointer nudges the key light; it never floods the surface
  float kd=length(max(abs(k)-vec2(.18,.1),0.));
  float key=exp(-kd*kd*28.);
  c+=vec3(1.,.9,.72)*key*(3.0+1.2*P);
  float s1=1.-smoothstep(.0,.09,abs(r.x+.62-.2*r.y));s1*=smoothstep(-.9,.3,r.y);
  float s2=1.-smoothstep(.0,.07,abs(r.y-.62+.25*r.x));s2*=smoothstep(-.9,.4,r.x);
  c+=vec3(1.,.86,.62)*(s1*1.3+s2*.9);
  c+=vec3(1.,.6,.25)*pow(max(-r.y,0.),1.6)*.9;
  return c;}
vec3 silk(vec2 fc){ // molten gold, display-space colour
  vec2 uv=fc/R;
  float sc=1./R.y;
  vec2 p=(fc-.5*R)*sc*1.15;
  float t=T*.6;
  float e=.006;
  float h=goo(p,t),hx=goo(p+vec2(e,0),t),hy=goo(p+vec2(0,e),t);
  vec3 n=normalize(vec3((h-hx)/e,(h-hy)/e,1.)*vec3(.5,.5,1.));
  vec3 v=vec3(0,0,1);
  vec3 rf=reflect(-v,n);
  vec2 lu=M/R;
  vec3 F0=vec3(1.,.74,.32);
  float ndv=max(dot(n,v),0.);
  vec3 F=F0+(1.-F0)*pow(1.-ndv,5.);
  vec3 col=studio(rf,lu)*F;
  vec3 L=normalize(vec3(lu*2.-1.,.7));vec3 Hv=normalize(L+v);
  col+=vec3(1.,.9,.7)*pow(max(dot(n,Hv),0.),300.)*6.;
  float ao=smoothstep(.12,.7,h);
  col*=mix(.22,1.,ao);
  col=clamp((col*(2.51*col+.03))/(col*(2.43*col+.59)+.14),0.,1.);
  col=pow(col,vec3(.4545));
  // keep the copy side calm, fade into the page at the edges
  // wide screens: calm the copy column on the left; tall (phone) screens: let it fill
  float tall=step(R.x,R.y);
  float side=mix(mix(.12,1.,smoothstep(.28,.80,uv.x)),mix(.55,1.,uv.x),tall);
  float vert=smoothstep(0.,.12,uv.y)*smoothstep(1.,.86,uv.y);
  float vign=1.-mix(.45,.3,tall)*length((uv-vec2(.72,.5))*vec2(.9,1.2));
  return col*side*vert*clamp(vign,0.,1.);}
void main(){
  vec3 col=silk(gl_FragCoord.xy);
  col+=(h21(gl_FragCoord.xy+T)-.5)*.012;   // a whisper of grain so gradients never band
  o=vec4(col,1);
}`;
  const VS = `#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0,1);}`;

  function start() {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) return;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
    if (/swiftshader|llvmpipe|software|microsoft basic/i.test(renderer) && !/[?&]gl=1/.test(location.search)) return;
    const sh = (t, s) => {
      const x = gl.createShader(t);
      gl.shaderSource(x, s);
      gl.compileShader(x);
      return gl.getShaderParameter(x, gl.COMPILE_STATUS) ? x : null;
    };
    const vs = sh(gl.VERTEX_SHADER, VS);
    const fs = sh(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return;
    const pr = gl.createProgram();
    gl.attachShader(pr, vs);
    gl.attachShader(pr, fs);
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    for (const n of ["R", "T", "M", "P"]) U[n] = gl.getUniformLocation(pr, n);
    stage.prepend(canvas);

    const phone = () => innerWidth < 900;
    let quality = phone() ? 0.9 : 1;
    let W = 0, Hh = 0, dpr = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 3) * quality;
      W = stage.clientWidth;
      Hh = stage.clientHeight;
      const px = W * Hh * dpr * dpr;
      const cap = phone() ? 3.2e6 : 8.3e6; /* up to 4K on desktop */
      if (px > cap) dpr *= Math.sqrt(cap / px);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(Hh * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    addEventListener("resize", () => { resize(); kick(); }, { passive: true });

    /* light: follows the pointer (mouse or finger); drifts slowly on its own otherwise */
    let mx = W * 0.86, my = Hh * 0.14, tx = mx, ty = my, lastMove = -1e9;
    addEventListener("pointermove", (e) => {
      tx = e.clientX;
      ty = e.clientY - stage.getBoundingClientRect().top;
      lastMove = performance.now();
      kick();
    }, { passive: true });

    /* scroll progress through the story: 0 = hero, 4 = protected */
    const progress = () => {
      const r = story.getBoundingClientRect();
      const span = r.height - innerHeight;
      return span > 0 ? Math.min(4, Math.max(0, (-r.top / span) * 4)) : 0;
    };
    const clamp = (v) => Math.min(1, Math.max(0, v));
    const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

    let visible = true, running = false, frames = 0, slow = 0, last = 0, sp = 0, flow = 9, prevNow = 0;
    const io = new IntersectionObserver((es) => { visible = es[0].isIntersecting; kick(); });
    io.observe(story);
    document.addEventListener("visibilitychange", kick);
    addEventListener("scroll", kick, { passive: true });

    function draw(now) {
      const s = progress();
      sp += (s - sp) * (reduce.matches ? 1 : 0.12);
      if (now - lastMove > 4000 && !reduce.matches) {
        tx = W * (0.78 + 0.08 * Math.sin(now / 5200));
        ty = Hh * (0.18 + 0.06 * Math.cos(now / 6100));
      }
      mx += (tx - mx) * 0.08;
      my += (ty - my) * 0.08;
      /* the gold churns at "Exposed" and settles, slower and brighter, by "Protected" */
      const calm = smooth(0.6, 3.8, sp);
      flow += reduce.matches ? 0 : Math.min(0.05, (now - (prevNow || now)) / 1000) * (1.25 - 0.7 * calm);
      prevNow = now;
      gl.uniform2f(U.R, canvas.width, canvas.height);
      gl.uniform1f(U.T, reduce.matches ? 9.0 : flow);
      gl.uniform2f(U.M, mx * dpr, (Hh - my) * dpr);
      gl.uniform1f(U.P, calm);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const idx = Math.min(4, Math.round(s));
      rail.forEach((li, i) => li.classList.toggle("is-on", i + 1 <= idx && idx > 0 ? i + 1 === idx : false));
      if (!frames) document.documentElement.classList.add("has-vault");
      frames++;
      /* adaptive quality: if frames run long, drop resolution (down to 40%) */
      if (last && now - last > 24) slow++;
      else slow = Math.max(0, slow - 1);
      last = now;
      if (slow > 20 && quality > 0.35) { quality *= 0.8; slow = 0; resize(); }
    }
    function loop(now) {
      if (!visible || document.hidden || reduce.matches) { running = false; last = 0; return; }
      draw(now);
      requestAnimationFrame(loop);
    }
    function kick() {
      if (reduce.matches) { requestAnimationFrame(draw); return; }
      if (!running && visible && !document.hidden) { running = true; requestAnimationFrame(loop); }
    }
    kick();
  }

  const go = () => ("requestIdleCallback" in window ? requestIdleCallback(start, { timeout: 1200 }) : setTimeout(start, 200));
  if (document.readyState === "complete") go();
  else addEventListener("load", go, { once: true });
})();
