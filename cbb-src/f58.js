// ===================== FACILITIES YOU CAN SEE =====================
// Your campus, drawn. Every facility is a building that grows with its level: an empty lot, a brick
// building, a glass-front renovation, then a lit-up modern tower in your colors. Charter flights is a
// jet on the apron that gets bigger. Building an upgrade opens a ribbon-cutting moment.

const FAC58={train:["Practice","🏋️"],med:["Sports med","🩺"],rec:["Recruiting","🤝"],film:["Film room","🎬"],acad:["Academics","📚"],travel:["Charter","✈️"]};
const FAC58_K=["acad","rec","train","film","med","travel"];
function lot58(k,l,x,c1,c2,id,foc){
  const w=128,gy=210,cx=x+w/2;let g="";
  if(k==="travel"){
    g+=`<rect x="${x}" y="${gy-4}" width="${w}" height="10" fill="#3a4150"/><path d="M${x+8} ${gy+1}h${w-16}" stroke="#f6d35b" stroke-width="1.4" stroke-dasharray="7 6"/>`;
    if(!l)g+=`<rect x="${x+20}" y="${gy-42}" width="${w-40}" height="38" fill="#6c737f"/><path d="M${x+16} ${gy-42}q${(w-32)/2} -22 ${w-32} 0z" fill="#7d8592"/><rect x="${x+38}" y="${gy-28}" width="${w-76}" height="24" fill="#2a2f38"/><text x="${cx}" y="${gy-46}" text-anchor="middle" font-size="8" fill="#e8ecf3" opacity=".8">BUS GARAGE</text>`;
    else{const s=[.62,.82,1.05][l-1],jx=cx,jy=gy-22;
      g+=`<g transform="translate(${jx} ${jy}) scale(${s})"><ellipse cx="0" cy="22" rx="56" ry="4" fill="#000" opacity=".3"/>
        <path d="M-58 2q4-9 18-9h70q22 0 30 7q-6 7-30 8h-74q-10 0-14-6z" fill="#f4f6fa"/>
        <path d="M-58 2q4-9 18-9h70q22 0 30 7q-8 2-30 2h-88z" fill="${c1}" opacity=".9"/>
        <path d="M-8 2l-26 22h12l34-21z" fill="#dfe4ec"/><path d="M-46-6l-10-18h9l16 16z" fill="${c1}"/>
        <path d="M-6-3l-14-12h8l20 11z" fill="#cfd5df"/>${[...Array(9)].map((_,i)=>`<circle cx="${-30+i*7}" cy="-1.5" r="1.6" fill="#1b2a44"/>`).join("")}
        <path d="M44-2q5 0 8 4h-10z" fill="#1b2a44"/>${l>=3?`<text x="-6" y="9" text-anchor="middle" font-size="6" font-weight="800" fill="${c2}" letter-spacing="1">TEAM ONE</text>`:""}</g>`;
      if(l>=2)g+=`<rect x="${x+4}" y="${gy-60}" width="34" height="56" fill="#59606d"/><path d="M${x+4} ${gy-60}h34l-6-8h-22z" fill="#6f7785"/><rect x="${x+10}" y="${gy-50}" width="22" height="7" fill="#9fd6ff" opacity=".8"/>`}
  }else if(!l){
    g+=`<rect x="${x+6}" y="${gy-6}" width="${w-12}" height="8" fill="#7a5a3a"/><path d="M${x+6} ${gy-6}v-20M${x+w-6} ${gy-6}v-20M${x+6} ${gy-22}h${w-12}M${x+6} ${gy-14}h${w-12}" stroke="#b9bfc8" stroke-width="1.2"/>
      <rect x="${cx-26}" y="${gy-52}" width="52" height="24" rx="2" fill="#f2b632"/><path d="M${cx-14} ${gy-28}v22M${cx+14} ${gy-28}v22" stroke="#6b4c1e" stroke-width="2.4"/>
      <text x="${cx}" y="${gy-42}" text-anchor="middle" font-size="7" font-weight="800" fill="#1b1b1b">COMING</text><text x="${cx}" y="${gy-33}" text-anchor="middle" font-size="7" font-weight="800" fill="#1b1b1b">SOON</text>
      <path d="M${x+w-30} ${gy-6}l8-14h6l8 14z" fill="#e66b1d"/><path d="M${x+w-27} ${gy-12}h12" stroke="#fff" stroke-width="1.6"/>`;
  }else if(l===1){
    const h=70,y=gy-h;g+=`<rect x="${x+10}" y="${y}" width="${w-20}" height="${h}" fill="url(#br58${id})"/><rect x="${x+6}" y="${y-6}" width="${w-12}" height="7" fill="#5a2e22"/>
      ${[0,1].map(r=>[0,1,2,3,4].map(c=>`<rect x="${x+18+c*20}" y="${y+10+r*24}" width="11" height="14" fill="#2a3346"/><rect x="${x+18+c*20}" y="${y+10+r*24}" width="11" height="5" fill="#9cc3e8" opacity=".35"/>`).join("")).join("")}
      <rect x="${cx-9}" y="${gy-20}" width="18" height="20" fill="#3b2218"/><rect x="${cx-22}" y="${y-18}" width="44" height="11" fill="${c1}"/><text x="${cx}" y="${y-10}" text-anchor="middle" font-size="7" font-weight="800" fill="${c2}">${FAC58[k][1]}</text>`;
  }else if(l===2){
    const h=100,y=gy-h;g+=`<rect x="${x+4}" y="${y}" width="${w-8}" height="${h}" fill="#c7ccd4"/><rect x="${x+4}" y="${y}" width="${w-8}" height="5" fill="${c1}"/>
      <rect x="${x+14}" y="${y+12}" width="${w-28}" height="${h-12}" fill="url(#gl58${id})"/>
      ${[1,2,3,4,5].map(i=>`<path d="M${x+14+i*(w-28)/6} ${y+12}v${h-12}" stroke="#e9edf3" stroke-width="1" opacity=".6"/>`).join("")}${[1,2,3].map(i=>`<path d="M${x+14} ${y+12+i*(h-12)/4}h${w-28}" stroke="#e9edf3" stroke-width="1" opacity=".55"/>`).join("")}
      <rect x="${x+w-26}" y="${y+16}" width="12" height="44" fill="${c1}"/><text x="${x+w-20}" y="${y+40}" text-anchor="middle" font-size="9" fill="${c2}">${FAC58[k][1]}</text>
      <rect x="${cx-12}" y="${gy-22}" width="24" height="22" fill="#1b2a44" opacity=".85"/>`;
  }else{
    const h=136,y=gy-h;g+=`<rect x="${x+2}" y="${y+30}" width="${w-4}" height="${h-30}" fill="#1c2535"/><path d="M${x+14} ${y+30}V${y}h${w-28}v${30}" fill="#1c2535"/>
      <rect x="${x+16}" y="${y+4}" width="${w-32}" height="${h-4}" fill="url(#tw58${id})"/>
      ${[...Array(9)].map((_,r)=>[...Array(7)].map((_,c)=>{const on=hashN(`${id}${k}${r}${c}`)%5;return on?`<rect x="${x+20+c*13.5}" y="${y+10+r*14}" width="9" height="8" fill="#ffd98a" opacity="${(.25+on*.15).toFixed(2)}"/>`:""}).join("")).join("")}
      ${[0,1,2,3].map(i=>`<rect x="${x+16+i*(w-36)/3}" y="${y+4}" width="4" height="${h-4}" fill="${c1}"/>`).join("")}
      <rect x="${x+2}" y="${gy-26}" width="${w-4}" height="26" fill="url(#gl58${id})"/><rect x="${x+2}" y="${gy-28}" width="${w-4}" height="3" fill="${c1}"/>
      <rect x="${cx-24}" y="${y-14}" width="48" height="14" rx="3" fill="${c1}" filter="url(#gw58${id})"/><text x="${cx}" y="${y-4}" text-anchor="middle" font-size="9" font-weight="800" fill="${c2}">${FAC58[k][1]}</text>
      <path d="M${x+8} ${gy}l-16 -${h+30}M${x+w-8} ${gy}l16 -${h+30}" stroke="#fff" stroke-width="10" opacity=".05"/>`;
  }
  const pips=[0,1,2].map(i=>`<circle cx="${cx-10+i*10}" cy="${gy+30}" r="3.2" fill="${i<l?c1:"none"}" stroke="${i<l?c1:"#8a93a3"}" stroke-width="1.2"/>`).join("");
  return `<g class="cp58-b${foc&&foc!==k?" dim":""}${foc===k?" foc":""}">${g}<text x="${cx}" y="${gy+20}" text-anchor="middle" class="cp58-l" fill="#e8eefb">${FAC58[k][0]}</text>${pips}</g>`;
}
function campus58(foc,rows){
  rows=rows||1;const t=T(S.user),c1=t.c1||"#1d5fb8",c2=t.c2||"#fff",id="c"+(foc||"")+rows,per=6/rows,RW=per*147+12,RH=252;
  const tree=x=>`<g><rect x="${x-1.5}" y="196" width="3" height="14" fill="#5a3d24"/><circle cx="${x}" cy="190" r="9" fill="#2f6b3a"/><circle cx="${x-4}" cy="193" r="6" fill="#3c8048"/></g>`,lamp=x=>`<g><path d="M${x} 210v-30" stroke="#5d6573" stroke-width="1.6"/><circle cx="${x}" cy="179" r="2.6" fill="#ffe7a8"/><circle cx="${x}" cy="179" r="9" fill="#ffe7a8" opacity=".18"/></g>`;
  const tot=FAC58_K.reduce((s,k)=>s+fac(k),0);
  const row=r=>{const ks=FAC58_K.slice(r*per,r*per+per);return `<g transform="translate(0 ${r*RH})"><rect width="${RW}" height="${RH}" fill="url(#sk58${id})"/>
    ${[...Array(Math.round(26/rows))].map((_,i)=>`<circle cx="${(hashN("s"+r+i)%RW)}" cy="${hashN("y"+r+i)%90}" r="${.6+hashN("r"+i)%10/10}" fill="#fff" opacity="${.3+hashN("o"+i)%5/10}"/>`).join("")}
    ${r===0?`<path d="${rows>1?"M80 128q146-70 292 0v40H80z":"M300 128q150-70 300 0v40H300z"}" fill="#141d2f" opacity=".85"/><text x="${rows>1?226:450}" y="122" text-anchor="middle" font-size="10" font-weight="800" fill="#cfd8ea" opacity=".55" letter-spacing="2">${esc((t.arena||"ARENA").toUpperCase()).slice(0,30)}</text>`:""}
    <rect y="206" width="${RW}" height="46" fill="#22402a"/><rect y="206" width="${RW}" height="3" fill="#2f5a3a"/>
    ${ks.slice(1).map((_,i)=>tree(148+i*147)+lamp(154+i*147)).join("")}
    ${ks.map((k,i)=>lot58(k,fac(k),10+i*147,c1,c2,id,foc)).join("")}</g>`};
  let vb=`0 0 ${RW} ${RH*rows}`;if(foc){const i=FAC58_K.indexOf(foc);vb=`${clamp(10+i*147-36,0,RW-200)} 46 200 206`}
  return `<svg class="cp58${rows>1?" cp58-2":foc?" cp58-f":" cp58-1"}" viewBox="${vb}" role="img" aria-label="Your campus: ${FAC58_K.map(k=>`${FAC58[k][0]} level ${fac(k)}`).join(", ")}">
    <defs><linearGradient id="sk58${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1730"/><stop offset=".6" stop-color="#22325a"/><stop offset="1" stop-color="${c1}" stop-opacity=".55"/></linearGradient>
      <pattern id="br58${id}" width="12" height="6" patternUnits="userSpaceOnUse"><rect width="12" height="6" fill="#8d4a36"/><path d="M0 5.5h12M6 0v3M0 3h12M2 3v3" stroke="#6e3527" stroke-width=".8"/></pattern>
      <linearGradient id="gl58${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfe3ff"/><stop offset=".5" stop-color="#5d8fc4"/><stop offset="1" stop-color="#26466e"/></linearGradient>
      <linearGradient id="tw58${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2b4466"/><stop offset=".5" stop-color="#3f6592"/><stop offset="1" stop-color="#1f3350"/></linearGradient>
      <filter id="gw58${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    ${[...Array(rows)].map((_,r)=>row(r)).join("")}
    ${foc?"":`<text x="${RW-10}" y="16" text-anchor="end" font-size="10" font-weight="800" fill="#e8eefb" opacity=".8">${tot}/18 BUILT</text>`}</svg>`;
}
const campusBoth58=()=>campus58(null,1)+campus58(null,2);
function campusPanel58(note){
  if(!G25())return "";const tot=FAC58_K.reduce((s,k)=>s+fac(k),0);
  const tier=tot>=15?"One of the best setups in the country.":tot>=10?"Facilities recruits notice.":tot>=5?"Getting there. Recruits see the cranes.":"Bare bones. Every upgrade shows.";
  return `<div class="panel cp58-p" data-c="blue"><div class="row" style="justify-content:space-between"><h3>🏗️ Your campus</h3><span class="tag">${tot}/18</span></div>${campusBoth58()}<p class="sub" style="margin:8px 0 0">${tier}${note?" "+note:""}</p></div>`;
}
function rib58HTML(){
  const R=S.rib58;if(!R||!FAC[R.k])return "";
  return `<div class="rib58" role="dialog" aria-label="Ribbon cutting"><div class="rib58-in panel">${[...Array(28)].map((_,i)=>`<i class="cf58" style="--x:${hashN("x"+i)%100}%;--d:${(hashN("d"+i)%20)/10}s;--h:${hashN("h"+i)%360}"></i>`).join("")}
    <span class="eyebrow">✂️ Ribbon cutting · level ${R.l}</span><div class="rib58-t">${esc(FAC[R.k][0])}</div>${campus58(R.k)}
    <p>${esc(FAC[R.k][1])}.</p><p class="sub">${R.l>=3?"Fully built. This is a showpiece now: recruits on visits will see it first.":"The building grows with every level. Recruits notice."}</p>
    <button class="btn big" data-act="rib58x">✂️ Cut the ribbon</button></div></div>`;
}
function patch58(){
  const ta=tabArena;tabArena=function(){const h=ta();let c="";try{if(G25())c=campusPanel58("Build upgrades on the Finances page or in the offseason.")}catch(e){}return c+h};
  const fh=finHTML;finHTML=function(){const h=fh();try{return campusPanel58()+h}catch(e){return h}};
  const fc=facHTML;facHTML=function(b){const h=fc(b);try{return (G25()?campusBoth58():"")+h}catch(e){return h}};
  const wrap=n=>{const f=ACT[n];if(!f)return;ACT[n]=function(d){const l0=fac(d.k);const r=f.apply(this,arguments);try{const l=fac(d.k);if(l>l0&&G25()){S.rib58={k:d.k,l};gtoast(FAC58[d.k][1],"Ribbon cutting",`${FAC[d.k][0]} · level ${l}`,"#7fe0a6")}}catch(e){}return r}};
  wrap("fac");wrap("finFac");
  ACT.rib58x=()=>{S.rib58=null};
  const r0=render;render=function(){r0();try{if(S&&S.rib58&&app.insertAdjacentHTML&&!app.querySelector(".rib58"))app.insertAdjacentHTML("beforeend",rib58HTML())}catch(e){}};
}
