/* The vault door: a real-time WebGL2 scene behind the home page scroll story.
   Exposed (door ajar, three red lock lights) -> Scanned (a brass sweep reads the dial)
   -> Fixed (bolts slide home, red turns gold) -> Protected (the wheel spins, the door seals).

   Decorative only: every word of the story is real HTML in the page, and an SVG drawing of the
   door shows wherever this doesn't run (no WebGL, software rendering, or no JavaScript).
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
uniform vec2 R;uniform float T;uniform vec2 M;uniform vec3 C;
uniform float A;uniform float S;uniform float F;uniform float W;
out vec4 o;
#define PI 3.14159265
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float band(float r,float a,float b,float e){return smoothstep(a-e,a+e,r)*(1.-smoothstep(b-e,b+e,r));}
float H(vec2 p,out float mat){
  float r=length(p),a=atan(p.y,p.x);float h=0.;mat=0.;float e=.006;
  float fr=band(r,1.05,1.24,e);h=max(h,.55*fr);if(fr>.5)mat=1.;
  float ra=mod(a+PI/24.,PI/12.)-PI/24.;vec2 rq=vec2(r-1.17,ra*1.17);float rv=1.-smoothstep(.012,.02,length(rq));h=max(h,.55+.25*rv*fr);
  float d1=band(r,.80,1.01,e);if(d1>.5)mat=2.;h=max(h,.5*d1);
  float ba=mod(a+PI/8.,PI/4.)-PI/8.;
  float ext=clamp(F/3.,0.,1.);float bl=.98+.14*ext;
  float bolt=(1.-smoothstep(.0,.012,abs(ba*r)-.035))*band(r,.93,bl,e);
  if(bolt>.5)mat=3.;h=max(h,.62*bolt);
  float hb=mod(a,PI/6.)-PI/12.;vec2 hq=vec2(r-.905,hb*.905);float head=1.-smoothstep(.022,.03,length(hq));
  h=max(h,.5+.3*head*d1);if(head*d1>.5)mat=3.;
  float a2=a+T*.04+W*1.6;
  float d2=band(r,.53,.78,e);if(d2>.5)mat=2.;
  float tk=mod(a2,PI/30.);float big=mod(a2,PI/6.);
  float tick=(1.-smoothstep(.002,.006,abs(tk-PI/60.)*r))*band(r,.70,.765,.003);
  float tickb=(1.-smoothstep(.003,.008,abs(big-PI/12.)*r))*band(r,.62,.765,.003);
  h=max(h,(.46-.08*max(tick,tickb))*d2);
  float a3=a-T*.03-W*3.2;
  float d3=band(r,.19,.51,e);if(d3>.5)mat=3.;h=max(h,.42*d3);
  float nt=mod(a3,PI/50.);h-=.05*d3*(1.-smoothstep(.002,.005,abs(nt-PI/100.)*r))*band(r,.45,.50,.003);
  float aw=a+W*PI*2.+.35;float sp=mod(aw,2.*PI/3.)-PI/3.;
  vec2 sq=vec2(r,sp*r);float spoke=(1.-smoothstep(.026,.034,abs(sq.y)))*step(.12,r)*(1.-smoothstep(.60,.61,r));
  vec2 kp=vec2(r-.63,sp*.63);float knob=1.-smoothstep(.045,.055,length(kp));
  float wh=max(spoke,knob);if(wh>.5)mat=3.;h=max(h,(.95+.1*knob)*wh);
  float hub=1.-smoothstep(.17,.18,r);if(hub>.5)mat=3.;h=max(h,1.05*hub);
  vec2 dq=abs(p);float dm=dq.x+dq.y;float dia=(1.-smoothstep(.088,.094,dm))*smoothstep(.074,.08,dm)+(1.-smoothstep(.044,.05,dm));
  h-=.06*dia*hub;
  return h;
}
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
  c+=vec3(1.,.9,.72)*key*3.4;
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
  vec2 fc=gl_FragCoord.xy;vec2 c=C.xy;float s=C.z;
  vec2 p=(fc-c)/s;
  float r=length(p),a=atan(p.y,p.x);
  vec3 col;
  if(r>1.32){col=vec3(0.);}
  else{
  float mat;float h=H(p,mat);
  float ep=1.2/s;float m2;
  float hx=H(p+vec2(ep,0),m2)-H(p-vec2(ep,0),m2);
  float hy=H(p+vec2(0,ep),m2)-H(p-vec2(0,ep),m2);
  vec3 n=normalize(vec3(-hx/(2.*ep)*.035,-hy/(2.*ep)*.035,1.));
  vec3 lp=vec3((M-c)/s,.9);
  vec3 L=normalize(lp-vec3(p,h*.08));vec3 Hh=normalize(L+vec3(0,0,1));
  float brush=n2(vec2(r*520.,a*2.))*.6+n2(vec2(r*1500.,a*5.))*.4;
  vec3 tg=normalize(vec3(-sin(a),cos(a),0.));
  float th=dot(tg,Hh);float aniso=pow(sqrt(max(0.,1.-th*th)),70.);
  vec3 steel=vec3(.085,.088,.095),dark=vec3(.022,.023,.026),brass=vec3(.52,.34,.13);
  vec3 alb=mat==3.?brass:(mat==2.?steel:(mat==1.?dark:vec3(.008)));
  alb*=.85+.3*brush;
  float dif=max(dot(n,L),0.);
  float spec=pow(max(dot(n,Hh),0.),mat==3.?60.:40.);
  col=alb*(.04+1.1*dif*dif);
  vec3 sc=mat==3.?vec3(1.,.86,.6):vec3(.9,.92,.95);
  col+=sc*spec*(mat==3.?.9:.45)*dif;
  col+=sc*aniso*(mat>=2.?(mat==3.?.45:.22):.04)*(.5+.5*brush)*(.3+.7*dif);
  col*=mix(.25,1.,smoothstep(.0,.42,h));
  // light leaking around the edge while the door is ajar
  float gap=band(r,1.005,1.05,.01);float side=smoothstep(-.2,1.,cos(a-.35));
  col+=vec3(1.,.72,.38)*gap*side*A*(1.6+.4*sin(T*1.7))*.9;
  col+=vec3(.9,.55,.25)*exp(-abs(r-1.03)*30.)*side*A*.25;
  // scan sweep
  float sw=mod(a-T*1.1,2.*PI);float sweep=exp(-sw*4.)*step(r,1.24)*step(.18,r)*smoothstep(.0,.06,sw);
  col+=vec3(.95,.65,.28)*sweep*.22*S;
  // three lock lights: red until fixed, then gold
  for(int i=0;i<3;i++){float ang=float(i)*2.1+.9;vec2 q=vec2(cos(ang),sin(ang))*.905;float d=length(p-q);
    float fixd=clamp(F-float(i),0.,1.);
    vec3 lc=mix(vec3(.95,.22,.16),vec3(1.,.78,.4),fixd);
    float pulse=mix(.6+.4*sin(T*3.+float(i)*1.7),1.,fixd);
    col=mix(col,lc*.9,(1.-smoothstep(.026,.032,d))*.85);
    col+=lc*exp(-d*28.)*pulse*mix(.45,.2,fixd);}
  // sealed: a brass glow runs round the frame
  col+=vec3(1.,.8,.45)*exp(-abs(r-1.14)*40.)*W*W*(.35+.15*sin(a*3.-T*2.));
  }
  float bg=smoothstep(1.24,1.25,r);
  vec2 spp=(fc-M)/R.y;float halo=exp(-dot(spp,spp)*3.);
  vec3 b=vec3(.006,.006,.007)+vec3(.05,.035,.015)*halo*.5+vec3(.03,.02,.008)*exp(-pow(r-1.28,2.)*30.);
  col=mix(col,b,bg);
  vec2 uv=fc/R;col*=.55+.45*pow(16.*uv.x*uv.y*(1.-uv.x)*(1.-uv.y),.25);
  col=pow(max(col,0.),vec3(.4545));
  vec3 sk=silk(fc);
  col=mix(col,max(col,sk),bg);
  col+=(h21(fc+T)-.5)*.02;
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
    for (const n of ["R", "T", "M", "C", "A", "S", "F", "W"]) U[n] = gl.getUniformLocation(pr, n);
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

    let visible = true, running = false, frames = 0, slow = 0, last = 0, sp = 0;
    const io = new IntersectionObserver((es) => { visible = es[0].isIntersecting; kick(); });
    io.observe(story);
    document.addEventListener("visibilitychange", kick);
    addEventListener("scroll", kick, { passive: true });

    function draw(now) {
      const s = progress();
      sp += (s - sp) * (reduce.matches ? 1 : 0.12);
      const t = reduce.matches ? 9.0 : now / 1000;
      if (now - lastMove > 4000 && !reduce.matches) {
        tx = W * (0.78 + 0.08 * Math.sin(now / 5200));
        ty = Hh * (0.18 + 0.06 * Math.cos(now / 6100));
      }
      mx += (tx - mx) * 0.08;
      my += (ty - my) * 0.08;
      const ph = phone();
      const rad = ph ? Math.min(W * 0.4, Hh * 0.22) : Math.min(Hh * 0.3, W * 0.2);
      const wrapRight = Math.min(W, (W + 1200) / 2) - (ph ? 0 : 40);
      const cx = ph ? W * 0.5 : wrapRight - rad * 1.08;
      const cy = ph ? 64 + rad * 1.12 : Hh * 0.53;
      gl.uniform2f(U.R, canvas.width, canvas.height);
      gl.uniform1f(U.T, t);
      gl.uniform2f(U.M, mx * dpr, (Hh - my) * dpr);
      gl.uniform3f(U.C, cx * dpr, (Hh - cy) * dpr, rad * dpr);
      gl.uniform1f(U.A, 1 - smooth(1.2, 2.6, sp));
      gl.uniform1f(U.S, smooth(0.9, 1.4, sp) * (1 - smooth(2.4, 3.0, sp)));
      gl.uniform1f(U.F, clamp((sp - 2.1) / 0.8) * 3);
      gl.uniform1f(U.W, smooth(3.05, 3.85, sp));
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
