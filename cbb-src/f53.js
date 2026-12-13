// ===================== ARENA 2.0 =====================
// A broadcast-angle arena: a curved bowl packed with fans in team colors (student section, empty seats when the
// building isn't full), hanging lights and haze, a center-hung video board, an LED ribbon, banners in the rafters,
// hoops at both ends, and a real perspective court (your court-designer wood, paint, logo and baseline).
// It grows with crowd level and with the Arena expansion / Video board builds, and gets a features checklist.

// A crowd tile: two staggered rows of fans with random size, skin, hair, shirt and the odd raised arm or phone light.
function tile53(id,w,h,shirts,seed,sc,stud,wild){
  const R=mulberry32(seed),SK=["#f1c7a0","#e0ac7e","#c68a5e","#a96a42","#8c5434","#5c3a26","#462818"],HR=["#120d0a","#1f140d","#33200f","#4e301a","#a87a3c","#120d0a"];
  let o=`<rect width="${w}" height="${h}" fill="#0b1022"/><rect y="${h/2-1}" width="${w}" height="2" fill="#060913" opacity=".7"/><rect y="${h-1}" width="${w}" height="2" fill="#060913" opacity=".7"/>`;
  for(let row=0;row<2;row++){const n=Math.round(w/(8+R()*1.2)),y0=row*h/2+h/2+1;
    for(let i=0;i<n;i++){const x=(i+.5+(row?.5:0))*w/n+(R()-.5)*2.2,s=(1.15+R()*.3),yy=y0-(R()*2.4)*(wild?1.6:1),sh=shirts[Math.floor(R()*shirts.length)],sk=SK[Math.floor(R()*SK.length)],hr=HR[Math.floor(R()*HR.length)];
      if(R()<(wild?.45:.14)){const d=R()<.5?-1:1;o+=`<path d="M${(x+d*2.6*s).toFixed(1)} ${(yy-6*s).toFixed(1)} l${(d*1.8*s).toFixed(1)} ${(-6.5*s).toFixed(1)}" stroke="${sk}" stroke-width="${(1.6*s).toFixed(1)}" stroke-linecap="round"/>`}
      o+=`<path d="M${(x-3.8*s).toFixed(1)} ${yy.toFixed(1)} q0 ${(-6.2*s).toFixed(1)} ${(3.8*s).toFixed(1)} ${(-6.2*s).toFixed(1)} q${(3.8*s).toFixed(1)} 0 ${(3.8*s).toFixed(1)} ${(6.2*s).toFixed(1)}z" fill="${sh}"/><circle cx="${x.toFixed(1)}" cy="${(yy-8.4*s).toFixed(1)}" r="${(2.5*s).toFixed(1)}" fill="${sk}"/>`;
      if(R()<.7)o+=`<path d="M${(x-2.5*s).toFixed(1)} ${(yy-8.6*s).toFixed(1)} a${(2.5*s).toFixed(1)} ${(2.5*s).toFixed(1)} 0 0 1 ${(5*s).toFixed(1)} 0z" fill="${hr}"/>`;
      if(R()<.03)o+=`<circle cx="${(x+3*s).toFixed(1)}" cy="${(yy-11*s).toFixed(1)}" r=".9" fill="#fff"/>`}}
  return `<pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${sc!==1?` patternTransform="scale(${sc})"`:""}>${o}</pattern>`;
}
function arenaSVG53(t,o={}){
  const K=o.k||"",cr=crowdOf(t),R=mulberry32(t.id*7919+cr),me=t.id===S.user&&!o.fake,c1=t.c1,c2=t.c2||"#fff";
  let exp=0,board=false;try{if(me){exp=bl50("arena");board=!!bl50("board")}}catch(e){}
  const upper=cr>=10||exp>=1,jumbo=cr>=6||board,ribbon=cr>=13||board,club=exp>=2,rafters=exp>=3||cr>=15;
  const X=S.ss&&S.ss.team===t.id&&!o.fake?S.ss:null,fill=o.fill!=null?o.fill:clamp(.55+t.pres*.07+(X?(X.energy-50)/200:0),.35,1);
  const blackout=o.theme?o.theme==="black":X&&Object.values(X.theme||{}).includes("black");
  // court settings
  let wood=WOODS.natural,paint=c1,logoTxt=t.abbr,base=t.name.toUpperCase();
  if(o.court){wood=WOODS[o.court.wood]||wood;paint=o.court.paint;logoTxt=o.court.logo;base=o.court.base}
  else if(me&&S.court&&S.court.team===S.user){const C=S.court;wood=WOODS[C.wood]||WOODS.natural;paint=C.paint==="c2"?c2:C.paint==="none"?null:c1;logoTxt=C.logo||t.abbr;base=C.base||base}
  const wA=wood[0]||c1,wB=wood[1]||`color-mix(in srgb,${c1} 80%,#000)`;
  // banners (same rules as before)
  const H=o.fake?[]:(S.history||[]).filter(h=>h.team===t.id),ban=[];
  H.slice().reverse().forEach(h=>{if(h.champ===h.team)ban.push(["NATIONAL","CHAMPIONS",h.season,"#ffd34d","#2a1c00"]);else if(/Final Four|National Championship/.test(h.result||""))ban.push(["FINAL","FOUR",h.season,"#e6ebf4","#0b1020"]);
    if(h.pt&&/Champions/.test(h.pt))ban.push([h.pt.split(" ")[0],"CHAMPIONS",h.season,c1,c2]);if(h.confChamp)ban.push([CONFS[t.conf].toUpperCase().slice(0,10),"CHAMPS",h.season,c1,c2]);else if(h.regChamp)ban.push(["REG. SEASON","CHAMPS",h.season,c1,c2])});
  (o.fake?[]:S.retired||[]).filter(r=>r.team===t.id).forEach(r=>ban.unshift(["NO. "+r.no,r.n.split(" ").pop().toUpperCase(),r.season,c2,c1]));
  const bans=ban.slice(0,12),bw=44,gap=8,half=Math.ceil(bans.length/2);
  const banX=i=>{if(!jumbo){const sx=450-(bans.length*(bw+gap)-gap)/2;return sx+i*(bw+gap)}const L=i<half,k=L?i:i-half,n=L?half:bans.length-half;return L?330-(n-k)*(bw+gap)+gap:570+k*(bw+gap)};
  // perspective floor mapping
  const y0=338,y1=500,P=(u,v)=>{const y=y0+(y1-y0)*v,xl=74-74*v,xr=826+74*v;return [xl+(xr-xl)*u,y]};
  const pts=a=>a.map(([u,v])=>P(u,v).map(n=>n.toFixed(1)).join(",")).join(" ");
  const arc=(cu,cv,ru,rv,a0,a1,n)=>{const o=[];for(let i=0;i<=n;i++){const a=a0+(a1-a0)*i/n;o.push([cu+Math.cos(a)*ru,cv+Math.sin(a)*rv])}return o};
  const U0=.05,U1=.95,V0=.1,V1=.9,lane=.19,lw=.24;
  const keyL=[[U0,.5-lw/2],[U0+lane,.5-lw/2],[U0+lane,.5+lw/2],[U0,.5+lw/2]],keyR=keyL.map(([u,v])=>[1-u,v]);
  const ftL=arc(U0+lane,.5,.06,lw/2,-Math.PI/2,Math.PI/2,16),ftR=ftL.map(([u,v])=>[1-u,v]);
  const tpL=[[U0,.14],...arc(U0+.05,.5,.2,.36,-Math.PI/2,Math.PI/2,28),[U0,.86]],tpR=tpL.map(([u,v])=>[1-u,v]);
  const cc=arc(.5,.5,.065,.23,0,Math.PI*2,30);
  // crowd
  const seat="#1c2440",bowlTop=196,bowlBot=318;
  let empty="";const nE=Math.round((1-fill)*240);for(let i=0;i<nE;i++){const x=R()*900,y=bowlTop+8+R()*(bowlBot-bowlTop-12);empty+=`<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(6+R()*14).toFixed(0)}" height="5" fill="${seat}"/>`}
  let flash="";for(let i=0;i<14;i++){const x=20+R()*860,y=(upper&&i%2?130:bowlTop+10)+R()*(upper&&i%2?50:100);flash+=`<circle class="ar53-fl" style="animation-delay:${(R()*6).toFixed(2)}s" cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="3" fill="#fff"/>`}
  const TH54={white:["#f4f6fb"],black:["#0b0b0f","#16161c"],pajama:["#f6a5c0","#a5c8f6","#c7f6a5","#f6e3a5"],hawaii:["#ff7a59","#ffd166","#06d6a0","#ef476f"],hero:["#d62828","#1d4ed8","#facc15"],retro:[c1,c2,"#e9dfc6"],pink:["#f472b6","#fbcfe8"]};
  const thm=o.theme&&TH54[o.theme],mix=o.mix||null;
  const SH=thm?[...thm,...thm,...thm].slice(0,6):mix?[mix[0],mix[1],mix[0],"#e9edf7",mix[1],mix[0]]:[c1,"#e9edf7","#e9edf7",c1,c1,c1];
  const SH2=thm?[...thm,...thm,...thm].slice(0,6):mix?[mix[1],"#cfd6e6",mix[0],mix[1],"#39405a",mix[0]]:[c1,c1,"#cfd6e6",c2,"#39405a",c1];
  const stud=thm?thm[0]:blackout?"#0b0b0f":mix?mix[0]:c1;
  const barn=o.barn!=null?o.barn:!o.fake&&/Fieldhouse|Cameron|Palestra|Hinkle|Gym|Pit\b|Phog|Coliseum|Pavilion|Barn/i.test(t.arena||"");
  const NM=me&&S.naming&&S.naming.team===S.user&&S.naming.years>0?S.naming.brand:null;
  const tiers=Math.min(5,1+Math.floor((cr-1)/3));let tierLines="";for(let i=1;i<tiers;i++){const y=bowlTop+(bowlBot-bowlTop)*i/tiers;tierLines+=`<path d="M0 ${(y+6).toFixed(0)} Q450 ${(y-8).toFixed(0)} 900 ${(y+6).toFixed(0)}" stroke="#000" stroke-opacity=".35" stroke-width="2" fill="none"/>`}
  let aisles="";for(let i=1;i<9;i++){const x=i*100;aisles+=`<line x1="${x+(x-450)*.08}" y1="${bowlTop}" x2="${x}" y2="${bowlBot}" stroke="#0a0f20" stroke-width="3" opacity=".7"/>`}
  // banners svg
  const banSVG=bans.map((b,i)=>{const x=banX(i);return `<g><line x1="${x+bw/2}" y1="40" x2="${x+bw/2}" y2="46" stroke="#55607e"/><path d="M${x} 46 h${bw} v62 l-${bw/2} 11 l-${bw/2} -11 z" fill="${b[3]}" stroke="rgba(255,255,255,.4)"/><text x="${x+bw/2}" y="62" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="6.6" fill="${b[4]}">${esc(b[0])}</text><text x="${x+bw/2}" y="72" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="6.6" fill="${b[4]}">${esc(b[1])}</text><text x="${x+bw/2}" y="94" text-anchor="middle" font-family="Graduate, serif" font-size="12" fill="${b[4]}">${b[2]}</text></g>`}).join("");
  const rec=o.fake?"":recStr(t.id);
  const jumboSVG=jumbo?`<g><line x1="430" y1="40" x2="430" y2="70" stroke="#3a4568" stroke-width="2"/><line x1="470" y1="40" x2="470" y2="70" stroke="#3a4568" stroke-width="2"/>
    ${NM?`<rect x="${450-Math.min(90,NM.length*3.6+14)}" y="52" width="${2*Math.min(90,NM.length*3.6+14)}" height="16" rx="3" fill="#f5f7fb" stroke="#0b0f1c" stroke-width="2"/><text x="450" y="63.5" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="${NM.length>22?7.5:9}" fill="#0b0f1c" letter-spacing=".5">${esc(NM.toUpperCase().slice(0,30))}</text>`:""}<rect x="368" y="70" width="164" height="10" rx="3" fill="#0b0f1c"/><rect x="372" y="72" width="156" height="5" fill="${c1}" class="ar53-led"/>
    <polygon points="352,82 368,80 368,160 352,156" fill="#070a14"/><polygon points="548,82 532,80 532,160 548,156" fill="#070a14"/>
    <rect x="368" y="80" width="164" height="80" rx="4" fill="#04060c" stroke="#2c3a62"/><rect x="374" y="86" width="152" height="52" rx="2" fill="${c1}"/>
    <rect x="374" y="86" width="152" height="52" rx="2" fill="url(#ar53${K}scr)"/><text x="450" y="112" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="${o.jumbo?17:20}" fill="${c2}" class="ar54-j1">${esc(o.jumbo?o.jumbo[0]:t.abbr)}</text><text x="450" y="129" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="9.5" fill="${c2}" opacity=".9" class="ar54-j2">${esc(o.jumbo?o.jumbo[1]:rec+" · "+t.arena.toUpperCase().slice(0,24))}</text>
    <rect x="374" y="142" width="152" height="12" fill="#0b0f1c"/><text x="450" y="151.5" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="8" fill="#ffc350" letter-spacing="2" class="ar53-led ar54-j3">${esc(o.led||"DEFENSE · DEFENSE · DEFENSE")}</text>
    <rect x="368" y="160" width="164" height="8" rx="3" fill="#0b0f1c"/><rect x="372" y="161.5" width="156" height="4" fill="${c1}" class="ar53-led"/>
    <ellipse cx="450" cy="210" rx="120" ry="16" fill="${c1}" opacity=".18"/></g>`:"";
  const ribbonY=upper?190:192;
  const hoop=(dir)=>{const [bx,by]=P(dir>0?.012:.988,.5),[rx]=P(dir>0?.058:.942,.5),top=by-118,bb=rx-dir*10;
    return `<g><ellipse cx="${bx.toFixed(0)}" cy="${(by+4).toFixed(0)}" rx="26" ry="7" fill="#000" opacity=".35"/><rect x="${(bx-14).toFixed(0)}" y="${(by-16).toFixed(0)}" width="28" height="20" rx="3" fill="#1d2744" stroke="${c1}" stroke-width="2"/>
    <path d="M${bx.toFixed(0)} ${(by-16).toFixed(0)} L${bx.toFixed(0)} ${top+20} L${(bb-dir*2).toFixed(0)} ${top+6}" stroke="#aab3c8" stroke-width="6" fill="none" stroke-linejoin="round"/>
    <rect x="${(bb-3).toFixed(1)}" y="${top-18}" width="6" height="44" rx="1" fill="#dff3ff" fill-opacity=".28" stroke="#f4f8ff" stroke-width="1.4"/><line x1="${(bb-1.5).toFixed(1)}" y1="${top-15}" x2="${(bb-1.5).toFixed(1)}" y2="${top+22}" stroke="#fff" stroke-opacity=".6" stroke-width=".6"/><rect x="${(bb-1).toFixed(1)}" y="${top-2}" width="2" height="12" fill="#ff6a1a"/>
    <ellipse cx="${(rx).toFixed(0)}" cy="${top+18}" rx="11" ry="3.4" fill="none" stroke="#ff6a1a" stroke-width="2.6"/><path d="M${(rx-10).toFixed(0)} ${top+19} L${(rx-6).toFixed(0)} ${top+38} L${(rx+6).toFixed(0)} ${top+38} L${(rx+10).toFixed(0)} ${top+19} M${(rx-6).toFixed(0)} ${top+28} L${(rx+6).toFixed(0)} ${top+28}" stroke="#fff" stroke-width="1" fill="none" opacity=".85"/></g>`};
  return `<svg class="arena ar53" viewBox="0 0 900 500" role="img" aria-label="${esc(t.arena)}: crowd level ${cr} of 15">
  <defs>
    <linearGradient id="ar53${K}bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#02030a"/><stop offset=".45" stop-color="#0a1024"/><stop offset="1" stop-color="#111a38"/></linearGradient>
    <radialGradient id="ar53${K}glow" cx=".5" cy=".62" r=".6"><stop offset="0" stop-color="#fff6dc" stop-opacity="${barn?.38:.28}"/><stop offset="1" stop-color="#fff6dc" stop-opacity="0"/></radialGradient>
    <linearGradient id="ar53${K}cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbe8" stop-opacity=".38"/><stop offset="1" stop-color="#fffbe8" stop-opacity="0"/></linearGradient>
    <linearGradient id="ar53${K}wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${wB}"/><stop offset=".5" stop-color="${wA}"/><stop offset="1" stop-color="${wB}"/></linearGradient>
    <radialGradient id="ar53${K}gloss" cx=".5" cy=".25" r=".55"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="ar53${K}scr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>
    <linearGradient id="ar53${K}shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".18" stop-color="#000" stop-opacity="0"/><stop offset=".82" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient>
    ${tile53(`ar53${K}cr`,216,40,SH,t.id*31+1,1,stud)}
    ${tile53(`ar53${K}cr2`,200,34,SH2,t.id*31+2,.8,null)}
    ${tile53(`ar53${K}st`,180,38,[stud,stud,stud,stud,stud,stud],t.id*31+3,1,stud,1)}
    ${o.visit?`<pattern id="ar53${K}vz" width="24" height="16" patternUnits="userSpaceOnUse"><rect width="24" height="16" fill="#0e1428"/><rect x="2" y="8" width="6.4" height="5.5" rx="2.2" fill="${o.visit}"/><circle cx="5.2" cy="6" r="2.3" fill="#e0ac7e"/><rect x="14" y="15" width="6.4" height="5.5" rx="2.2" fill="${o.visit}"/><circle cx="17.2" cy="13" r="2.3" fill="#8d5a3b"/></pattern>`:""}<filter id="ar53${K}bl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter><filter id="ar53${K}dof"><feGaussianBlur stdDeviation=".55"/></filter><linearGradient id="ar53${K}dp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#03050c" stop-opacity=".55"/><stop offset=".5" stop-color="#03050c" stop-opacity=".12"/><stop offset="1" stop-color="#03050c" stop-opacity="0"/></linearGradient><clipPath id="ar53${K}bowl"><path d="M0 ${bowlTop+8} Q450 ${bowlTop-10} 900 ${bowlTop+8} L900 ${bowlBot} L0 ${bowlBot} Z"/></clipPath>
  </defs>
  <rect width="900" height="500" fill="url(#ar53${K}bg)"/>
  ${barn?`<rect width="900" height="200" fill="#1a0f08" opacity=".55"/>${[...Array(7)].map((_,i)=>`<path d="M${-60+i*170} 120 Q${25+i*170} -10 ${110+i*170} 120" stroke="#5a3a1e" stroke-width="7" fill="none" opacity=".85"/>`).join("")}`:""}<path d="M0 40 Q450 -20 900 40" stroke="${barn?"#4a2f18":"#1b2443"}" stroke-width="22" fill="none"/>
  <g stroke="${barn?"#6b4423":"#2a3558"}" stroke-width="2">${[0,1].map(r=>`<line x1="10" y1="${34+r*8}" x2="890" y2="${34+r*8}"/>`).join("")}${[...Array(30)].map((_,i)=>`<line x1="${10+i*30}" y1="34" x2="${25+i*30}" y2="42"/>`).join("")}</g>
  ${[150,330,570,750].map((x,i)=>`<g class="ar53-cone" style="animation-delay:${i*.8}s"><polygon points="${x-6},44 ${x+6},44 ${x+90-i*30},338 ${x-90+i*30+40},338" fill="url(#ar53${K}cone)"/><rect x="${x-9}" y="40" width="18" height="7" rx="2" fill="#dfe6f5"/></g>`).join("")}
  ${banSVG}
  ${upper?`<g><path d="M0 ${rafters?118:128} Q450 ${rafters?96:108} 900 ${rafters?118:128} L900 186 L0 186 Z" fill="url(#ar53${K}cr2)" filter="url(#ar53${K}dof)"/><path d="M0 ${rafters?118:128} Q450 ${rafters?96:108} 900 ${rafters?118:128} L900 186 L0 186 Z" fill="url(#ar53${K}dp)"/><path d="M0 ${rafters?118:128} Q450 ${rafters?96:108} 900 ${rafters?118:128}" stroke="#000" stroke-opacity=".5" stroke-width="3" fill="none"/><rect y="176" width="900" height="12" fill="#0a0f1e"/></g>`:""}
  ${club?`<g><rect x="0" y="186" width="900" height="10" fill="#0d1328"/>${[...Array(22)].map((_,i)=>`<rect x="${8+i*41}" y="188" width="34" height="6" rx="1" fill="#ffd97a" opacity="${(.35+R()*.5).toFixed(2)}"/>`).join("")}</g>`:""}
  ${ribbon?`<g><rect x="0" y="${ribbonY-2}" width="900" height="13" fill="#05070f"/><rect x="0" y="${ribbonY}" width="900" height="9" fill="${c1}"/><text x="450" y="${ribbonY+7.2}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="7.5" font-weight="700" fill="${c2}" letter-spacing="2" class="ar53-led">${esc(o.ribbon||(NM?Array(3).fill(t.abbr+"   ★   "+NM.toUpperCase()).join("   ★   "):Array(6).fill(t.abbr).join("   ★   ")))}</text></g>`:""}
  <g class="ar53-crowd"><g clip-path="url(#ar53${K}bowl)"><rect y="${bowlTop-12}" width="900" height="${bowlBot-bowlTop+14}" fill="url(#ar53${K}cr)"/><rect x="0" y="${bowlTop-12}" width="150" height="${bowlBot-bowlTop+14}" fill="url(#ar53${K}st)"/>${empty}${tierLines}${aisles}</g>${o.visit?`<g clip-path="url(#ar53${K}bowl)"><rect x="770" y="${bowlTop+40}" width="130" height="${bowlBot-bowlTop-40}" fill="url(#ar53${K}vz)"/></g>`:""}</g>
  <rect y="${bowlTop-12}" width="900" height="${bowlBot-bowlTop+14}" fill="url(#ar53${K}shade)"/><rect y="${bowlTop-12}" width="900" height="${(bowlBot-bowlTop)*.6}" fill="url(#ar53${K}dp)" opacity=".7"/>
  ${flash}${jumboSVG}
  <rect x="0" y="318" width="900" height="22" fill="#0b0f1e"/>${ribbon||jumbo?`<rect x="0" y="320" width="900" height="7" fill="${c1}" opacity=".9"/><text x="450" y="325.6" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="5" font-weight="700" fill="${c2}" letter-spacing="4">${esc(((o.side||t.arena).toUpperCase()+" · ").repeat(5))}</text>`:""}
  <g>${[...Array(9)].map((_,i)=>`<rect x="${60+i*14}" y="329" width="10" height="9" rx="2" fill="${c1}"/><rect x="${714+i*14}" y="329" width="10" height="9" rx="2" fill="#3a4258"/>`).join("")}</g>
  <rect x="380" y="326" width="140" height="14" rx="2" fill="#070a14"/><rect x="383" y="328" width="134" height="9" fill="${c1}"/><text x="450" y="335.2" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="6.5" font-weight="700" fill="${c2}" letter-spacing="2">${esc(t.name.toUpperCase().slice(0,26))}</text>
  <polygon points="${pts([[0,0],[1,0],[1,1],[0,1]])}" fill="url(#ar53${K}wood)"/>
  ${[...Array(11)].map((_,i)=>{const v=(i+1)/12,[xa,ya]=P(0,v),[xb]=P(1,v);return `<line x1="${xa.toFixed(0)}" y1="${ya.toFixed(1)}" x2="${xb.toFixed(0)}" y2="${ya.toFixed(1)}" stroke="#000" stroke-opacity="${(.05+R()*.06).toFixed(2)}" stroke-width="1"/>`}).join("")}
  ${paint?`<polygon points="${pts([[0,0],[1,0],[1,V0],[0,V0]])}" fill="${paint}"/><polygon points="${pts([[0,V1],[1,V1],[1,1],[0,1]])}" fill="${paint}"/><polygon points="${pts([[0,V0],[U0,V0],[U0,V1],[0,V1]])}" fill="${paint}"/><polygon points="${pts([[U1,V0],[1,V0],[1,V1],[U1,V1]])}" fill="${paint}"/>
    <polygon points="${pts(keyL)}" fill="${paint}" opacity=".92"/><polygon points="${pts(keyR)}" fill="${paint}" opacity=".92"/>`:""}
  <g fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" opacity=".95">
    <polygon points="${pts([[U0,V0],[U1,V0],[U1,V1],[U0,V1]])}"/><polyline points="${pts([[.5,V0],[.5,V1]])}"/>
    <polygon points="${pts(keyL)}"/><polygon points="${pts(keyR)}"/><polyline points="${pts(ftL)}"/><polyline points="${pts(ftR)}"/>
    <polyline points="${pts(tpL)}"/><polyline points="${pts(tpR)}"/><polygon points="${pts(cc)}"/></g>
  <polygon points="${pts(cc)}" fill="${paint||c1}" opacity=".9"/>
  <text x="450" y="${(P(.5,.5)[1]+7).toFixed(1)}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="21" fill="${paint===c2?c1:c2}">${esc(logoTxt)}</text>
  <text x="450" y="${(P(.5,.965)[1]+2).toFixed(1)}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="11" letter-spacing="6" fill="${paint?(paint===c2?c1:c2):"#fff"}" opacity=".95">${esc(base.slice(0,24))}</text>
  <g filter="url(#ar53${K}bl)" opacity=".5">${jumbo?`<rect x="392" y="352" width="116" height="34" rx="6" fill="${c1}" opacity=".55"/>`:""}${[150,330,570,750].map(x=>`<ellipse cx="${x+(x<450?40:-40)}" cy="${y0+60}" rx="44" ry="10" fill="#fff8e6" opacity=".45"/>`).join("")}<rect x="0" y="${y0+2}" width="900" height="10" fill="${c1}" opacity=".35"/></g>
  <polygon points="${pts([[0,0],[1,0],[1,1],[0,1]])}" fill="url(#ar53${K}gloss)"/>
  <rect width="900" height="500" fill="url(#ar53${K}glow)"/>
  ${hoop(1)}${hoop(-1)}
  ${o.bunting?`<g>${[...Array(9)].map((_,i)=>`<path d="M${i*100} 203 q50 18 100 0" fill="${["#c8102e","#f5f7fb","#0c2d6b"][i%3]}" stroke="#0b0f1c" stroke-width="1" opacity=".95"/>`).join("")}</g>`:""}
  ${o.storm?storm54(P,R,o.storm):""}
  </svg>`;
}
function arenaFeat53(t){
  const cr=crowdOf(t);let exp=0,board=false;try{exp=bl50("arena");board=!!bl50("board")}catch(e){}
  const F=[["📺","Video board",cr>=6||board,"Crowd level 6, or build the video board"],["🏟️","Upper deck",cr>=10||exp>=1,"Crowd level 10, or expand the arena"],["💡","LED ribbon boards",cr>=13||board,"Crowd level 13, or build the video board"],["🥂","Club level",exp>=2,"Arena expansion level 2"],["🏗️","Rafters seating",exp>=3||cr>=15,"Arena expansion level 3, or max crowd"]];
  return `<div class="ar53-f">${F.map(([i,n,on,how])=>`<div class="${on?"on":""}"><span>${on?i:"🔒"}</span><b>${n}</b><small>${on?"Built":esc(how)}</small></div>`).join("")}</div>
  <p class="sub" style="margin:8px 0 0">Build upgrades with budget money on <button class="linkbtn ar53-l" data-act="tab" data-t="finance">Finances → Spend it</button>.</p>`;
}
function patch53(){
  arenaSVG=function(t){try{return arenaSVG53(t,{k:"m"})}catch(e){return ""}};
  const ta=tabArena;tabArena=function(){const h=ta();try{if(!G25()||isMP())return h;const t=T(S.user),a=h.indexOf('<svg class="arena'),i=a<0?-1:h.indexOf("</svg>",a);if(i<0)return h;return h.slice(0,i+6)+arenaFeat53(t)+h.slice(i+6)}catch(e){return h}};
}
