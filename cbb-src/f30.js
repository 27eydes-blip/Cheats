// ===================== REALISTIC COURTS =====================
// A regulation college floor: maple planks, gloss, painted lane, real markings, center-court logo and a team-colored border.
// Court coordinates stay 940x500 (1 unit = 1.2 in); the border sits outside them so shots and players line up as before.
const FLOOR_CACHE=new Map();let COURT_N=0;
function toHex(c){if(/^#[0-9a-f]{6}$/i.test(c))return c;const m=/color-mix\(in srgb,\s*(#[0-9a-f]{6})\s+(\d+)%,\s*(#[0-9a-f]{6})\)/i.exec(c||"");
  if(!m)return "#d9a868";const a=parseInt(m[1].slice(1),16),b=parseInt(m[3].slice(1),16),t=+m[2]/100;
  return "#"+[16,8,0].map(k=>Math.round(((a>>k)&255)*t+((b>>k)&255)*(1-t)).toString(16).padStart(2,"0")).join("")}
function woodShade(c,f){return shade(toHex(c),f)}
function planks(base,key){
  if(FLOOR_CACHE.has(key))return FLOOR_CACHE.get(key);const R=frng(fhash(key)),out=[],H=500,w=7.5;
  for(let y=0,i=0;y<H;y+=w,i++){const f=.9+R()*.17;out.push(`<rect x="0" y="${y.toFixed(1)}" width="940" height="${w}" fill="${woodShade(base,f)}"/>`);
    let x=-R()*180;while(x<940){x+=120+R()*220;if(x<940)out.push(`<rect x="${x.toFixed(0)}" y="${y.toFixed(1)}" width="1.1" height="${w}" fill="#000" opacity=".16"/>`)}
    for(let k=0;k<3;k++){const gx=R()*940,gl=40+R()*160;out.push(`<rect x="${gx.toFixed(0)}" y="${(y+1+R()*(w-2)).toFixed(1)}" width="${gl.toFixed(0)}" height=".7" fill="#000" opacity="${(.05+R()*.06).toFixed(2)}"/>`)}
    out.push(`<rect x="0" y="${(y+w-.6).toFixed(1)}" width="940" height=".6" fill="#000" opacity=".12"/>`)}
  const s=out.join("");FLOOR_CACHE.set(key,s);return s;
}
function courtLogo(tid,cs){
  const t=T(tid);let src=null;
  if(S&&S.customLogos&&S.customLogos[t.id!=null?t.id:tid])src=S.customLogos[t.id!=null?t.id:tid];
  else if(typeof logosOn==="function"&&logosOn()&&typeof ESPN_ID!=="undefined"&&ESPN_ID[t.abbr]&&cs.logo===t.abbr)src=logoSrc(ESPN_ID[t.abbr],200);
  return src?`<image href="${src}" x="414" y="194" width="112" height="112" opacity=".93" preserveAspectRatio="xMidYMid meet"/>`
    :`<text x="470" y="262" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="800" font-size="${cs.logo.length>4?26:36}" fill="${cs.logoC}" opacity=".92">${esc(cs.logo)}</text>`;
}
function courtSVG2(home,away,shots,opt={}){
  const h=T(home),cs=courtStyle(home),id="ct"+(++COURT_N),L=/^var/.test(cs.line)?"#f6f7fb":cs.line,lw=2.2,paint=cs.paint==="transparent"?null:cs.paint;
  const apron=woodShade(/^#/.test(h.c1)?h.c1:"#1e3a8a",.62),txt=/^#/.test(h.c2)&&h.c2.toLowerCase()!==h.c1.toLowerCase()?h.c2:"#ffffff";
  const end=x=>{const left=x<470,s=left?1:-1,bx=left?0:940,r=left?52.5:887.5,lane=left?0:750,ft=left?190:750,dir=left?1:0;
    const hash=[70,80,110,140,170].map((d,i)=>{const X=left?d:940-d,wd=i===1?12:2.2;return `<rect x="${left?X:X-wd}" y="182" width="${wd}" height="8" fill="${L}"/><rect x="${left?X:X-wd}" y="310" width="${wd}" height="8" fill="${L}"/>`}).join("");
    return `${paint?`<rect x="${lane}" y="190" width="190" height="120" fill="${paint}" opacity=".86"/><rect x="${lane}" y="190" width="190" height="120" fill="url(#${id}gl)" opacity=".5"/>`:""}
    <rect x="${lane+1.1}" y="191.1" width="187.8" height="117.8" fill="none" stroke="${L}" stroke-width="${lw}"/>${hash}
    <path d="M${ft} 190 A60 60 0 0 ${dir} ${ft} 310" fill="none" stroke="${L}" stroke-width="${lw}"/>
    <path d="M${ft} 190 A60 60 0 0 ${1-dir} ${ft} 310" fill="none" stroke="${L}" stroke-width="${lw}" stroke-dasharray="9 7"/>
    <path d="M${bx} 33.5 H${r+s*46.8} A221.5 221.5 0 0 ${dir} ${r+s*46.8} 466.5 H${bx}" fill="none" stroke="${L}" stroke-width="${lw}"/>
    <path d="M${r-s*12.5} 210 H${r} A40 40 0 0 ${dir} ${r} 290 H${r-s*12.5}" fill="none" stroke="${L}" stroke-width="${lw}"/>
    <rect x="${left?bx+280:bx-283}" y="0" width="2.4" height="30" fill="${L}"/><rect x="${left?bx+280:bx-283}" y="470" width="2.4" height="30" fill="${L}"/>
    <g opacity=".9"><rect x="${left?36:898}" y="215" width="6" height="70" fill="#f2f2f2" stroke="#333" stroke-width=".8"/><line x1="${left?42:898}" y1="250" x2="${r-s*7.5}" y2="250" stroke="#999" stroke-width="2"/>
      <circle cx="${r}" cy="250" r="7.5" fill="none" stroke="#e8590c" stroke-width="2.6"/></g>`};
  const list=opt.all?shots:shots.slice(-14),n=list.length;
  const dots=list.map((s,i)=>{const [x,y,m,t]=s,c=T(t).c1,mine=opt.user!=null?t===opt.user:true,op=opt.all?(mine?1:.55):(.35+.65*(i+1)/n);
    return m?`<circle cx="${x}" cy="${y}" r="${opt.all?7:9}" fill="${c}" stroke="#fff" stroke-width="2" opacity="${op.toFixed(2)}"/>`:`<g opacity="${op.toFixed(2)}" stroke="${c}" stroke-width="3.5"><line x1="${x-6}" y1="${y-6}" x2="${x+6}" y2="${y+6}"/><line x1="${x-6}" y1="${y+6}" x2="${x+6}" y2="${y-6}"/></g>`}).join("");
  const lastOne=!opt.all&&n?list[n-1]:null,base=cs.base||h.name.toUpperCase(),conf=(CONFS[h.conf]||"").toUpperCase();
  return `<svg class="court court2" viewBox="-34 -34 1008 568" role="img" aria-label="${esc(h.name)} home court. Filled circles are made shots, crosses are misses">
    <defs><linearGradient id="${id}gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient>
      <radialGradient id="${id}sp" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}vg" cx="50%" cy="50%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient>
      <clipPath id="${id}cl"><rect x="0" y="0" width="940" height="500"/></clipPath></defs>
    <rect x="-34" y="-34" width="1008" height="568" fill="${apron}"/>
    <rect x="-34" y="-34" width="1008" height="568" fill="url(#${id}gl)"/>
    <text x="470" y="-11" text-anchor="middle" font-family="Graduate,Rockwell,serif" font-size="19" letter-spacing="10" fill="${txt}" opacity=".9">${esc(conf)}</text>
    <text x="470" y="526" text-anchor="middle" font-family="Graduate,Rockwell,serif" font-size="19" letter-spacing="10" fill="${txt}" opacity=".9">${esc(conf)}</text>
    <text x="-14" y="250" text-anchor="middle" font-family="Graduate,Rockwell,serif" font-size="18" letter-spacing="6" fill="${txt}" opacity=".9" transform="rotate(-90 -14 250)">${esc(base.slice(0,22))}</text>
    <text x="954" y="250" text-anchor="middle" font-family="Graduate,Rockwell,serif" font-size="18" letter-spacing="6" fill="${txt}" opacity=".9" transform="rotate(90 954 250)">${esc(base.slice(0,22))}</text>
    <g clip-path="url(#${id}cl)">
      <rect x="0" y="0" width="940" height="500" fill="${toHex(cs.wood)}"/>${planks(cs.wood,cs.key+"|"+cs.wood)}
      <circle cx="470" cy="250" r="60" fill="${cs.center}" opacity=".22"/>
      ${end(0)}${end(940)}
      <rect width="940" height="500" fill="none"/>
      <line x1="470" y1="0" x2="470" y2="500" stroke="${L}" stroke-width="${lw}"/><circle cx="470" cy="250" r="60" fill="none" stroke="${L}" stroke-width="${lw}"/><circle cx="470" cy="250" r="20" fill="none" stroke="${L}" stroke-width="${lw}"/>
      ${courtLogo(home,cs)}
      <ellipse cx="250" cy="160" rx="230" ry="110" fill="url(#${id}sp)"/><ellipse cx="700" cy="330" rx="230" ry="110" fill="url(#${id}sp)"/><ellipse cx="470" cy="60" rx="300" ry="40" fill="url(#${id}sp)" opacity=".6"/>
      <rect x="0" y="0" width="940" height="500" fill="url(#${id}gl)"/><rect x="0" y="0" width="940" height="500" fill="url(#${id}vg)"/>
    </g>
    <rect x="${lw/2}" y="${lw/2}" width="${940-lw}" height="${500-lw}" fill="none" stroke="${L}" stroke-width="${lw*1.4}"/>
    ${dots}${lastOne?`<circle cx="${lastOne[0]}" cy="${lastOne[1]}" r="18" fill="none" stroke="#fff" stroke-width="2.5" opacity=".8"/>`:""}
  </svg>`;
}
function patch30(){courtSVG=courtSVG2;
  if(typeof document!=="undefined"&&document.head&&!document.getElementById("css30")){const st=document.createElement("style");st.id="css30";
    st.textContent=".court.court2{border:0;border-radius:10px;box-shadow:0 14px 34px rgba(0,0,0,.5)}.courtwrap .court-fl{inset:auto;left:3.373%;top:5.986%;width:93.254%;height:88.028%;border-radius:0}";document.head.appendChild(st)}}
