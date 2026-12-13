// ===================== ULTRA REAL =====================
// Live court: players are drawn as people seen from the broadcast camera above (shoulders, arms, head with the
// same skin and hair as their portrait, jersey with the number on the back, a soft floor shadow), and the ball has
// seams and a shadow that separates from it in the air. Everything draws at the screen's full resolution (up to 3x).
// Portraits get a media-day look: blurred arena lights behind the player, a key light, a rim light, and film grain.

const LOOK55=new Map();
function look55(p){
  let L=LOOK55.get(p.n);if(L)return L;
  const R=frng(fhash(p.n)),t=FACE_SKIN.reduce((s,x)=>s+x[1],0)*R();let a=t,skin=FACE_SKIN[0][0];for(const x of FACE_SKIN){a-=x[1];if(a<=0){skin=x[0];break}}
  let hair=FACE_HAIR[Math.floor(R()*FACE_HAIR.length)];const si=FACE_SKIN.findIndex(x=>x[0]===skin);if(si>2&&(hair==="#a87a3c"||hair==="#6e2d14"))hair="#120d0a";
  const o=typeof originOf==="function"?originOf(p):null;if(o==="af"){skin="#3a2015";hair="#0d0907"}if(o==="eu"){skin="#f5d3bb"}
  const hh=!o&&typeof herOf==="function"?herOf(p.n):null;if(hh==="b"||hh==="n"){skin=["#8c5434","#714128","#59321f","#462818"][Math.floor(R()*4)];hair="#120d0a"}if(hh==="w"){skin=["#f0c8a4","#ebbf9a","#f5d6bf"][Math.floor(R()*3)];if(hair==="#120d0a"&&R()<.4)hair="#4e301a"}if(hh==="h"){skin="#c68a5e";hair="#1f140d"}if(hh==="a"){skin="#e8c195";hair="#0f0b09"}
  L={skin,hair,skinD:shade(skin,.72),bald:R()<.08};LOOK55.set(p.n,L);return L;
}
function drawPlayer55(ctx,x,y,rr,ang,jersey,trim,num,lk,glow,star){
  // floor glow / star ring / shadow
  if(glow){ctx.save();ctx.globalAlpha=.55;const gr=ctx.createRadialGradient(x,y+rr*.2,rr*.2,x,y+rr*.2,rr*1.9);gr.addColorStop(0,"rgba(110,210,255,.75)");gr.addColorStop(1,"rgba(110,210,255,0)");ctx.fillStyle=gr;ctx.beginPath();ctx.ellipse(x,y+rr*.2,rr*1.9,rr*1.25,0,0,6.283);ctx.fill();ctx.restore()}
  if(star){ctx.beginPath();ctx.ellipse(x,y+rr*.25,rr*1.45,rr*.95,0,0,6.283);ctx.strokeStyle="rgba(255,195,80,.95)";ctx.lineWidth=rr*.14;ctx.stroke()}
  ctx.save();ctx.translate(x+rr*.28,y+rr*.5);ctx.scale(1,.62);const sg=ctx.createRadialGradient(0,0,rr*.2,0,0,rr*1.25);sg.addColorStop(0,"rgba(0,0,0,.5)");sg.addColorStop(1,"rgba(0,0,0,0)");ctx.fillStyle=sg;ctx.beginPath();ctx.arc(0,0,rr*1.25,0,6.283);ctx.fill();ctx.restore();
  ctx.save();ctx.translate(x,y);ctx.rotate(ang);
  // arms
  ctx.fillStyle=lk.skin;for(const s of [-1,1]){ctx.beginPath();ctx.ellipse(rr*.18,s*rr*1.02,rr*.42,rr*.22,s*.35,0,6.283);ctx.fill();ctx.fillStyle=lk.skinD;ctx.beginPath();ctx.arc(rr*.5,s*rr*1.1,rr*.17,0,6.283);ctx.fill();ctx.fillStyle=lk.skin}
  // torso (jersey)
  const jg=ctx.createLinearGradient(-rr,-rr,rr*.6,rr);jg.addColorStop(0,shade(jersey,1.25));jg.addColorStop(.55,jersey);jg.addColorStop(1,shade(jersey,.62));
  ctx.beginPath();ctx.ellipse(0,0,rr*.62,rr*1.02,0,0,6.283);ctx.fillStyle=jg;ctx.fill();ctx.lineWidth=rr*.09;ctx.strokeStyle=trim;ctx.stroke();
  // shoulder straps
  ctx.strokeStyle=trim;ctx.lineWidth=rr*.08;for(const s of [-1,1]){ctx.beginPath();ctx.moveTo(-rr*.38,s*rr*.55);ctx.lineTo(rr*.28,s*rr*.5);ctx.stroke()}
  // head
  const hg=ctx.createRadialGradient(-rr*.12,-rr*.12,rr*.05,0,0,rr*.5);hg.addColorStop(0,shade(lk.skin,1.15));hg.addColorStop(1,lk.skinD);
  ctx.beginPath();ctx.arc(rr*.04,0,rr*.46,0,6.283);ctx.fillStyle=hg;ctx.fill();
  if(!lk.bald){ctx.beginPath();ctx.arc(rr*.02,0,rr*.44,Math.PI*.62,Math.PI*1.38);ctx.closePath();ctx.fillStyle=lk.hair;ctx.fill()}ctx.fillStyle="rgba(255,255,255,.28)";ctx.beginPath();ctx.ellipse(rr*.14,-rr*.12,rr*.12,rr*.08,0,0,6.283);ctx.fill();
  ctx.restore();
  // number on the back, always upright so it reads
  ctx.save();ctx.font=`800 ${(rr*.78).toFixed(1)}px Chakra Petch, Barlow Condensed, sans-serif`;ctx.textAlign="center";ctx.textBaseline="middle";ctx.lineWidth=rr*.16;ctx.strokeStyle="rgba(0,0,0,.55)";
  const ny=y+rr*1.38;ctx.strokeText(String(num),x,ny);ctx.fillStyle="#fff";ctx.fillText(String(num),x,ny);ctx.restore();
}
function drawBall55(ctx,bx,by,bz,sx,sy){
  const gx=bx*sx,gy=by*sy,r=(7.5+bz*.05)*sx;
  // floor shadow shrinks as the ball rises
  ctx.save();ctx.globalAlpha=clamp(.5-bz*.005,.12,.5);ctx.fillStyle="#000";ctx.beginPath();ctx.ellipse(gx+2*sx,gy+3*sy,7*sx*(1-bz*.004),3.6*sy*(1-bz*.004),0,0,6.283);ctx.fill();ctx.restore();
  const y=(by-bz)*sy,g=ctx.createRadialGradient(gx-r*.35,y-r*.4,r*.1,gx,y,r);g.addColorStop(0,"#ffb35c");g.addColorStop(.6,"#e8701f");g.addColorStop(1,"#8f3a0c");
  ctx.save();ctx.shadowColor="rgba(255,150,60,.65)";ctx.shadowBlur=10*sx;ctx.beginPath();ctx.arc(gx,y,r,0,6.283);ctx.fillStyle=g;ctx.fill();ctx.restore();
  ctx.save();ctx.strokeStyle="rgba(40,14,2,.85)";ctx.lineWidth=Math.max(.8,r*.12);ctx.beginPath();ctx.arc(gx,y,r,0,6.283);ctx.stroke();
  ctx.beginPath();ctx.moveTo(gx-r,y);ctx.lineTo(gx+r,y);ctx.stroke();ctx.beginPath();ctx.moveTo(gx,y-r);ctx.lineTo(gx,y+r);ctx.stroke();
  ctx.beginPath();ctx.arc(gx-r*1.25,y,r*.85,-.9,.9);ctx.stroke();ctx.beginPath();ctx.arc(gx+r*1.25,y,r*.85,Math.PI-.9,Math.PI+.9);ctx.stroke();ctx.restore();
}
function floorLoop55(){
  floorRAF=null;const W=WATCH;if(!W)return;const c=app.querySelector(".court-fl");
  if(c&&W.fl){const ctx=c.getContext("2d"),r=c.getBoundingClientRect(),d=Math.min(3,devicePixelRatio||1);
    if(c.width!==Math.round(r.width*d)){c.width=Math.round(r.width*d);c.height=Math.round(r.height*d)}
    const sx=c.width/940,sy=c.height/500,F=W.fl,g=W.g,big=clamp(520/Math.max(1,r.width),1,1.75);ctx.clearRect(0,0,c.width,c.height);
    ctx.imageSmoothingQuality="high";
    const all=[...(g.lu[g.away]||[]).map(p=>[p,g.away]),...(g.lu[g.home]||[]).map(p=>[p,g.home])];
    const B=basketFor(g,F.att!=null?F.att:g.poss);
    // draw back to front so nearer players overlap farther ones
    const list=[];
    for(const [p,id] of all){const cur=F.cur[p.id],tg0=F.tg[p.id];if(!cur||!tg0)continue;const tg=typeof motionTarget==="function"?motionTarget(W,p,id,tg0):tg0;
      const dx=(tg[0]-cur[0])*.12,dy=(tg[1]-cur[1])*.12;cur[0]+=dx;cur[1]+=dy;list.push([p,id,cur])}
    list.sort((a,b)=>a[2][1]-b[2][1]);
    for(const [p,id,cur] of list){const t=T(id),hm=id===g.home,x=cur[0]*sx,y=cur[1]*sy,rr=15*sx*big*1.02,off=id===F.att;
      let ang=Math.atan2(250-cur[1],B.x-cur[0]);if(!off)ang+=Math.PI;
      drawPlayer55(ctx,x,y,rr,ang,hm?t.c1:"#f4f6fb",hm?(t.c2||"#fff"):t.c1,p.no,look55(p),off&&F.ball&&F.ball.hold===p.id,!!p.mp)}
    const b=F.ball;let bx=null,by=null,bz=0;
    if(b&&b.from){const k=Math.min(1,(performance.now()-b.t0)/b.dur);bx=b.from[0]+(b.to[0]-b.from[0])*k;by=b.from[1]+(b.to[1]-b.from[1])*k;bz=Math.sin(k*Math.PI)*60;if(k>=1&&!b.made){bx+=(Math.random()-.5)*20}}
    else if(b&&b.hold&&F.cur[b.hold]){const q=holdPos(W,b);bx=q[0];by=q[1]}
    if(bx!=null)drawBall55(ctx,bx,by,bz,sx,sy);
    fxDraw(ctx,W,sx,sy);
  }
  if(WATCH&&!matchMedia("(prefers-reduced-motion: reduce)").matches)floorRAF=requestAnimationFrame(floorLoop);
}

// Live court: arena light reflections on the finish and darker, deeper edges.
function courtReal55(s){
  const i=s.lastIndexOf("</g>\n    <rect x=");if(i<0)return s;
  const id="r55"+(hashN(s.length+"")%1e6).toString(36);
  const add=`<defs><radialGradient id="${id}a" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff8e6" stop-opacity=".2"/><stop offset="1" stop-color="#fff8e6" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".32"/><stop offset=".12" stop-color="#000" stop-opacity="0"/><stop offset=".88" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".32"/></linearGradient>
    <linearGradient id="${id}c" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".28"/><stop offset=".1" stop-color="#000" stop-opacity="0"/><stop offset=".9" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient></defs>
    ${[[160,120],[400,120],[540,380],[780,380],[160,380],[780,120]].map(([x,y])=>`<ellipse cx="${x}" cy="${y}" rx="70" ry="22" fill="url(#${id}a)"/>`).join("")}
    <rect width="940" height="40" y="6" fill="#fff" opacity=".035"/><rect width="940" height="500" fill="url(#${id}b)"/><rect width="940" height="500" fill="url(#${id}c)"/>`;
  return s.slice(0,i)+add+s.slice(i);
}

// Portraits: media-day photo look.
const FACE55=new Map();
function faceReal55(svg,team,size){
  const m=svg.match(/radialGradient id="([a-z0-9]+)s"/);if(!m)return svg;const id=m[1],c2=team&&team.c2||"#ffffff",R=frng(fhash(id));
  const bk=[...Array(10)].map(()=>`<circle cx="${(R()*100).toFixed(1)}" cy="${(R()*48).toFixed(1)}" r="${(3+R()*7).toFixed(1)}" fill="url(#${id}k)" opacity="${(.25+R()*.5).toFixed(2)}"/>`).join("");
  const defs=`<radialGradient id="${id}k"><stop offset="0" stop-color="${R()<.5?"#fff6dc":c2}" stop-opacity=".55"/><stop offset=".7" stop-color="#fff6dc" stop-opacity=".12"/><stop offset="1" stop-color="#fff6dc" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".18" stop-color="#fff" stop-opacity="0"/><stop offset=".82" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#bfe6ff" stop-opacity=".22"/></linearGradient>
    <radialGradient id="${id}v" cx="50%" cy="42%" r="70%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></radialGradient>
    ${size>=110?`<filter id="${id}g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="${fhash(id)%97}"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .9 0"/></filter>`:""}`;
  let s=svg.replace("</defs>",defs+"</defs>");
  const bgK=`<rect width="100" height="100" fill="url(#${id}b)"/>`;if(s.includes(bgK))s=s.replace(bgK,bgK+bk);
  const end=s.lastIndexOf("</svg>");if(end<0)return svg;
  s=s.slice(0,end)+`<rect width="100" height="100" fill="url(#${id}r)" style="mix-blend-mode:screen"/><rect width="100" height="100" fill="url(#${id}v)"/>${size>=110?`<rect width="100" height="100" filter="url(#${id}g)" opacity=".09" style="mix-blend-mode:overlay"/>`:""}`+s.slice(end);
  return s;
}

function patch55(){
  floorLoop=floorLoop55;
  const cs=courtSVG;courtSVG=function(home,away,shots,opt){const s=cs(home,away,shots,opt);try{return courtReal55(s)}catch(e){return s}};
  const fs=faceSVG;faceSVG=function(seed,team,size,opts){const s=fs(seed,team,size,opts);try{const k=s.length+"|"+s.slice(0,240)+"|"+size;let o=FACE55.get(k);if(!o){o=faceReal55(s,team,+size||64);if(FACE55.size>600)FACE55.clear();FACE55.set(k,o)}return o}catch(e){return s}};
}
