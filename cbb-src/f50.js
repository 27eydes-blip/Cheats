// ===================== MONEY, TOWN & HOME-AND-HOMES =====================
// 1) Real things to spend the athletic budget on: big builds (arena expansion, video board, performance lab, visit suite,
//    team jet, hall of fame) and yearly spends (NIL collective, Midnight Madness, elite camp). Each one does something.
// 2) City projects you pay for (fan plaza, hotel tower, bridge lights...) that raise the town level (now 10 levels) and
//    show up in a brand-new animated skyline.
// 3) Home-and-home series now matter: quad value, TV, a sellout gate premium, a louder building, and wins that move recruits.

const PRICE50=[1,.75,.55,.45];
const c50=v=>Math.round(v*PRICE50[tierOf(T(S.user))]*10)/10;
const BUILD50={
  arena:["🏟️","Arena expansion","+12% more seats per level. Bigger gates and a louder building.",[8,14,22]],
  board:["📺","Video board & light show","A louder home crowd (+home-court edge) and tickets sell better.",[6]],
  lab:["🧬","Player performance lab","Returning players get a chance at +1 rating every offseason, per level.",[9,15]],
  suite:["🛎️","Recruit visit suite","+3% commit chance on new recruits and steady interest growth, per level.",[5,9]],
  jet:["✈️","Team jet","Cuts travel fatigue in half on every road trip.",[12]],
  hof:["🏛️","Program Hall of Fame","+2% on new recruits, and the town is proud of it (+6 town points).",[7]],
};
const YEAR50={
  nil:["💰","NIL collective donation","Recruits' interest grows faster all season. Bigger gift, bigger effect.",[2,5,10]],
  mm:["🎉","Midnight Madness production","A huge tip-off party: +5 town points and a buzz on social.",[1.5]],
  camp:["🏕️","Elite summer camp","Every recruit on your board gets +3 interest right now.",[1.2]],
};
const CITY50={
  mural:["🖼️","Downtown mural",1.5,3,"A five-story mural of your team"],
  water:["🗼","Water tower",2,4,"Your logo on the town water tower"],
  lights:["🔦","Searchlight show",3,5,"Searchlights over the arena on game nights"],
  bridge:["🌉","Bridge lights",5,7,"The river bridge lit up in team colors"],
  plaza:["🎡","Fan plaza & Ferris wheel",6,8,"A fan plaza with a Ferris wheel by the arena"],
  district:["🍔","Arena district",8,9,"Restaurants and bars around the arena"],
  tower:["🏨","Team hotel tower",9,10,"A tall hotel with your name lit on top"],
  statue:["🗿","Bronze coach statue",4,6,"A bronze statue outside the arena"],
};
const TLV50=["Quiet town","Small town","College town","Game-day town","Busy town","Hoops town","Boomtown","Destination","Big city","Basketball capital","Hoops mecca"];

function p50(){S.p50=S.p50||{};const u=S.user;if(!S.p50[u])S.p50[u]={b:{},y:{},city:{}};const P=S.p50[u];if(!P.y||P.y.season!==S.season)P.y={season:S.season};return P}
const bl50=k=>{try{return (S.p50&&S.p50[S.user]&&S.p50[S.user].b[k])||0}catch(e){return 0}};
const yl50=k=>{try{const y=S.p50&&S.p50[S.user]&&S.p50[S.user].y;return y&&y.season===S.season?(y[k]||0):0}catch(e){return 0}};
const city50=k=>{try{return !!(S.p50&&S.p50[S.user]&&S.p50[S.user].city[k])}catch(e){return false}};
function tl50(){const X=S.town&&S.town.team===S.user?S.town:null;return X?Math.min(10,Math.floor(Math.max(0,X.pts)/22)):0}
function tpts50(){const X=S.town&&S.town.team===S.user?S.town:null;return X?Math.max(0,X.pts):0}
const recB50=()=>bl50("suite")*.03+bl50("hof")*.02+Math.max(0,tl50()-6)*.006;
function pay50(c,what){const F=fin();if(!F||F.bal<c)return false;ledAdd("upgrades",-c);return true}
function rtBump50(v){try{const R=rt();if(!R)return;const u=S.user;for(const c of R.pool)if(c.committed==null&&c.int&&c.int[u]!=null)c.int[u]=Math.min(99,c.int[u]+v)}catch(e){}}

// ---------- home-and-home ----------
const K50=v=>v<.1?`$${Math.max(5,Math.round(v*1000/5)*5)}K`:M$(v);
function hhBonus50(X){const F=fin();if(!F)return 0;return Math.max(.01,gateAt(F.price)*(T(X).pres>=4?1:.5))}
function hhSet50(){const s=new Set();try{for(const o of (S.hhOff&&S.hhOff.season===S.season&&S.hhOff.list)||[])if(o.done)s.add(o.X);for(const x of S.hh||[])if(x.season===S.season)s.add(x.opp)}catch(e){}return s}
function hhVal50(o){
  const X=o.X,t=T(X),r=netOf(X)||200,site=o.home?"h":"a",q=quadOf(r,site),out=[];
  out.push([`Quad ${q}`,q===1?"good":q===2?"blue":"",q===1?"Big résumé win and the AD notices":q===2?"Solid résumé game":"Low résumé value"]);
  if(t.pres>=4||r<=25)out.push(["National TV","blue","Recruits everywhere are watching"]);
  if(o.home)out.push([`Sellout · +${K50(hhBonus50(X))}`,"amber","Premium gate and a louder building"]);
  else out.push(["Road test","","Win there and recruits notice"]);
  return {q,r,chips:out};
}
function hhHTML50(){
  const L=hhOffers();if(!L.length)return "";const due=(S.hh||[]).filter(x=>x.season===S.season+1);
  return `<div class="panel hh50" data-c="blue"><h3>🤝 Home-and-home offers</h3>
    <p class="muted hh50-d">Sign a two-year series: one game this season, the return game next season. Home legs sell out at a premium and play louder; wins in these games move recruits and the town.</p>
    <div class="hh50-l">${L.map(o=>{const t=T(o.X),v=hhVal50(o);return `<div class="hh50-c ${o.done?"done":""}" style="--c1:${t.c1}">
      <div class="hh50-h">${badge(t)}<div class="hh50-n"><b>${esc(t.name)}</b><span>${ovr(t)} OVR · NET #${v.r} · ${o.home?"at your place this year":"at their place this year"}</span></div></div>
      <div class="hh50-ch">${v.chips.map(c=>`<span class="tag ${c[1]}" title="${esc(c[2])}">${esc(c[0])}</span>`).join("")}</div>
      <div class="hh50-f"><span class="sub">${esc(v.chips[0][2])}. Next year: ${o.home?"you go there":"they come to you"}.</span>${o.done?'<span class="tag good">✓ Signed</span>':`<button class="small-btn" data-act="hhYes" data-id="${o.X}">Sign the series</button>`}</div></div>`}).join("")}</div>
    ${due.length?`<p class="sub hh50-nx">📅 Locked in for next season: ${due.map(x=>`${x.home?"vs":"at"} ${esc(T(x.opp).name)}`).join(", ")}</p>`:""}</div>`;
}

// ---------- the town ----------
function townSVG50(){
  const X=town(),me=T(S.user),L=tl50(),c1=me.c1,c2=me.c2||"#fff",bad=X.items.some(x=>x.k==="empty"),has=k=>X.items.some(i=>i.k===k)||city50(k);
  const H=(s)=>{let h=hashN(me.abbr+s);h=Math.imul(h^(h>>>16),2246822507);h=Math.imul(h^(h>>>13),3266489909);return (h^(h>>>16))>>>0};let out="";
  // stars
  let st="";for(let i=0;i<34;i++){const x=H("sx"+i)%600,y=H("sy"+i)%110,r=(H("sr"+i)%3)*.35+.5;st+=`<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" class="${i%4===0?"t50-tw":""}" style="animation-delay:${(i%7)*.4}s" opacity="${(.4+(i%5)/10).toFixed(2)}"/>`}
  // back skyline (silhouettes)
  let back="",x=-10;while(x<610){const w=26+H("bw"+x)%34,h=40+H("bh"+x)%40+L*9;back+=`<rect x="${x}" y="${208-h}" width="${w}" height="${h}" fill="url(#t50back)"/>`;x+=w+2}
  // mid skyline with lit windows
  let mid="";x=0;const n=7+L;const lots=[];for(let i=0;i<n;i++){const w=30+H("mw"+i)%30,h=55+H("mh"+i)%55+L*11;lots.push([x,w,h]);x+=w+(i%3?3:22);if(x>600)break}
  lots.forEach(([bx,w,h],i)=>{if(bx>150&&bx<300)return;const col=i%3===0?`color-mix(in srgb,${c1} 70%,#0b1020)`:i%3===1?"#18203a":"#202a48",y=208-h,dark=bad&&i%3===0;
    mid+=`<rect x="${bx}" y="${y}" width="${w}" height="${h}" fill="${col}"/>`;
    mid+=`<rect x="${bx+4}" y="${y+8}" width="${w-8}" height="${h-12}" fill="url(#${dark?"t50wd":i%2?"t50w":"t50w2"})"/>`;
    if(h>110&&i%2===0)mid+=`<line x1="${bx+w/2}" y1="${y}" x2="${bx+w/2}" y2="${y-16}" stroke="#8892b0" stroke-width="1.5"/><circle cx="${bx+w/2}" cy="${y-17}" r="2.2" fill="#ff4d4d" class="t50-bl"/>`;
    if(i%4===2)mid+=`<rect x="${bx-2}" y="${y-4}" width="${w+4}" height="5" fill="${c1}"/>`});
  // hotel tower
  const tower=has("tower")?`<g><rect x="470" y="40" width="46" height="168" fill="#141c34"/><rect x="474" y="58" width="38" height="146" fill="url(#t50w)"/><polygon points="470,40 493,18 516,40" fill="${c1}"/><rect x="476" y="42" width="34" height="14" fill="${c1}" class="t50-glow"/><text x="493" y="53" text-anchor="middle" font-size="10" font-weight="900" fill="${c2}">${esc(me.abbr)}</text></g>`:"";
  // searchlights
  const sl=has("lights")||L>=6?`<g class="t50-sl"><polygon points="215,200 160,0 190,0" fill="url(#t50beam)"/></g><g class="t50-sl b"><polygon points="235,200 280,0 310,0" fill="url(#t50beam)"/></g>`:"";
  // arena
  const arena=`<g><ellipse cx="225" cy="206" rx="110" ry="16" fill="${c1}" opacity=".35" class="t50-tw" style="animation-duration:4s"/><path d="M140 208 L140 166 Q225 104 310 166 L310 208 Z" fill="#1a2240"/><path d="M146 166 Q225 112 304 166" fill="none" stroke="#2c3866" stroke-width="10"/><path d="M140 166 Q225 104 310 166" fill="none" stroke="${c1}" stroke-width="5"/><path d="M152 170 Q225 120 298 170" fill="none" stroke="#ffd97a" stroke-width="2" opacity=".85" stroke-dasharray="2 6" class="t50-tw" style="animation-duration:1.6s"/>
    ${[0,1,2,3,4,5,6].map(i=>`<rect x="${150+i*20}" y="186" width="10" height="9" fill="#ffd97a" opacity="${i%2?.55:.85}"/>`).join("")}
    <rect x="150" y="172" width="150" height="12" rx="2" fill="${c1}"/><text x="225" y="181.5" text-anchor="middle" font-size="8.5" font-weight="900" fill="${c2}" letter-spacing="1.2">${esc((me.arena||"ARENA").toUpperCase().slice(0,30))}</text>
    <rect x="198" y="196" width="54" height="12" fill="#fff3c4"/><line x1="225" y1="196" x2="225" y2="208" stroke="#1a2240" stroke-width="1.5"/><circle cx="225" cy="118" r="7" fill="${c1}" stroke="#ffd97a" stroke-width="1.5"/><text x="225" y="121" text-anchor="middle" font-size="7">🏀</text></g>`;
  // water tower
  const water=has("water")?`<g><line x1="96" y1="208" x2="104" y2="150" stroke="#8892b0" stroke-width="2"/><line x1="128" y1="208" x2="120" y2="150" stroke="#8892b0" stroke-width="2"/><ellipse cx="112" cy="140" rx="24" ry="17" fill="#c9d1e6"/><text x="112" y="145" text-anchor="middle" font-size="12" font-weight="900" fill="${c1}">${esc(me.abbr)}</text></g>`:"";
  // ferris wheel
  let fw="";if(has("plaza")){let sp="",cab="";for(let i=0;i<8;i++){const a=i*Math.PI/4,cx=Math.cos(a)*30,cy=Math.sin(a)*30;sp+=`<line x1="0" y1="0" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#c9d1e6" stroke-width="1"/>`;cab+=`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.6" fill="${i%2?c1:"#ffd34d"}"/>`}
    fw=`<g transform="translate(340 170)"><line x1="-14" y1="38" x2="0" y2="0" stroke="#8892b0" stroke-width="2"/><line x1="14" y1="38" x2="0" y2="0" stroke="#8892b0" stroke-width="2"/><g class="t50-fw"><circle r="30" fill="none" stroke="#c9d1e6" stroke-width="1.5"/>${sp}${cab}</g></g>`}
  // mural / street sign / billboard / statue / district
  const mural=has("mural")?`<g><rect x="40" y="128" width="44" height="80" fill="${c1}"/><text x="62" y="176" text-anchor="middle" font-size="22">🏀</text><text x="62" y="198" text-anchor="middle" font-size="8" font-weight="900" fill="${c2}">${esc(me.abbr)}</text></g>`:"";
  const street=X.items.some(i=>i.k==="street")?`<g><rect x="380" y="214" width="96" height="14" rx="2" fill="#1e7b3a"/><text x="428" y="224" text-anchor="middle" font-size="7.5" font-weight="800" fill="#fff">COACH ${esc(coachNm().toUpperCase().slice(0,10))} WAY</text></g>`:"";
  const fire=X.items.some(i=>i.k==="billboard")?`<g><line x1="60" y1="92" x2="60" y2="120" stroke="#8892b0" stroke-width="3"/><line x1="120" y1="92" x2="120" y2="120" stroke="#8892b0" stroke-width="3"/><rect x="14" y="56" width="152" height="36" fill="#fff" stroke="#c22" stroke-width="3"/><text x="90" y="79" text-anchor="middle" font-weight="900" font-size="12" fill="#c22">FIRE COACH ${esc(coachNm().toUpperCase().slice(0,10))}</text></g>`:"";
  const statue=has("statue")?`<g><rect x="304" y="196" width="18" height="12" fill="#6b7280"/><path d="M309 196 L309 178 Q313 172 317 178 L317 196 Z" fill="#b08d57"/><circle cx="313" cy="174" r="4" fill="#b08d57"/></g>`:"";
  const district=has("district")?`<g>${[0,1,2,3].map(i=>`<rect x="${560-i*26}" y="186" width="22" height="22" fill="${["#e4572e","#ffd34d","#2ec4b6",c1][i]}" opacity=".85"/><rect x="${563-i*26}" y="192" width="16" height="6" fill="#fff8d6" opacity=".8"/>`).join("")}</g>`:"";
  // ground, river, bridge, cars
  let bridge="";if(has("bridge")){const ay=bx=>246-4*(bx-330)/240*(1-(bx-330)/240)*28;let cab="",lt="";for(let i=1;i<12;i++){const bx=330+i*20;cab+=`<line x1="${bx}" y1="${ay(bx).toFixed(1)}" x2="${bx}" y2="246" stroke="#c9d1e6" stroke-width=".8" opacity=".7"/>`}for(let i=0;i<=12;i++){const bx=330+i*20;lt+=`<circle cx="${bx}" cy="${ay(bx).toFixed(1)}" r="1.9" fill="${i%2?"#ffd34d":c1}" class="t50-tw" style="animation-delay:${i*.15}s"/>`}
    bridge=`<g><rect x="322" y="246" width="256" height="4" fill="#2a3358"/><rect x="326" y="238" width="6" height="22" fill="#2a3358"/><rect x="568" y="238" width="6" height="22" fill="#2a3358"/>${cab}<path d="M330 246 Q450 190 570 246" fill="none" stroke="${c1}" stroke-width="3"/>${lt}</g>`}
  const cars=`<g class="t50-car"><rect x="0" y="212" width="14" height="5" rx="2" fill="#e4572e"/><circle cx="14" cy="214.5" r="1.6" fill="#fff6c2"/></g><g class="t50-car b"><rect x="0" y="218" width="14" height="5" rx="2" fill="#2ec4b6"/><circle cx="0" cy="220.5" r="1.6" fill="#ff6b6b"/></g><g class="t50-car c"><rect x="0" y="212" width="12" height="5" rx="2" fill="#ffd34d"/><circle cx="12" cy="214.5" r="1.6" fill="#fff6c2"/></g>`;
  const pop=Math.round((18+L*L*9+L*14)*1000+hashN(me.name)%900*10);
  out=`<svg class="townsvg t50" viewBox="0 0 600 260" role="img" aria-label="${esc(me.name)} skyline at night">
  <defs><linearGradient id="t50sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050816"/><stop offset=".55" stop-color="#101a3d"/><stop offset="1" stop-color="color-mix(in srgb,${c1} 55%,#101a3d)"/></linearGradient>
  <linearGradient id="t50back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2550"/><stop offset="1" stop-color="#121a38"/></linearGradient>
  <linearGradient id="t50beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff6c2" stop-opacity=".55"/><stop offset="1" stop-color="#fff6c2" stop-opacity="0"/></linearGradient>
  <linearGradient id="t50riv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="color-mix(in srgb,${c1} 35%,#07102a)"/><stop offset="1" stop-color="#040714"/></linearGradient>
  <radialGradient id="t50moon"><stop offset="0" stop-color="#fffbe8"/><stop offset=".25" stop-color="#fff3c4"/><stop offset=".3" stop-color="#fff3c4" stop-opacity=".25"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient>
  <pattern id="t50w" width="9" height="12" patternUnits="userSpaceOnUse"><rect width="4.5" height="6.5" fill="#ffd97a" opacity=".9"/></pattern>
  <pattern id="t50w2" width="27" height="24" patternUnits="userSpaceOnUse"><rect width="4.5" height="6.5" fill="#ffd97a" opacity=".85"/><rect x="9" width="4.5" height="6.5" fill="#ffd97a" opacity=".3"/><rect x="18" width="4.5" height="6.5" fill="#9fe0ff" opacity=".7"/><rect y="12" width="4.5" height="6.5" fill="#ffd97a" opacity=".2"/><rect x="9" y="12" width="4.5" height="6.5" fill="#ffd97a" opacity=".9"/><rect x="18" y="12" width="4.5" height="6.5" fill="#ffd97a" opacity=".55"/></pattern>
  <pattern id="t50wd" width="18" height="24" patternUnits="userSpaceOnUse"><rect width="4.5" height="6.5" fill="#ffd97a" opacity=".15"/><rect x="9" y="12" width="4.5" height="6.5" fill="#ffd97a" opacity=".5"/></pattern><clipPath id="t50rc"><rect y="226" width="600" height="34"/></clipPath></defs>
  <rect width="600" height="260" fill="url(#t50sky)"/>${st}<circle cx="540" cy="46" r="60" fill="url(#t50moon)"/>
  ${sl}<path d="M0 208 L0 170 Q80 150 160 168 T330 160 T480 166 T600 158 L600 208 Z" fill="#0d1430" opacity=".9"/>${back}<g id="t50m">${mid}</g>${water}${mural}${tower}${arena}${fw}${statue}${district}${fire}
  <rect y="208" width="600" height="18" fill="#0a0e1c"/><rect y="216" width="600" height="1" fill="#ffd34d" opacity=".25" stroke-dasharray="10 8"/>${cars}${street}
  <rect y="226" width="600" height="34" fill="url(#t50riv)"/><use href="#t50m" transform="translate(0 434) scale(1 -1)" opacity=".16" clip-path="url(#t50rc)"/>${[0,1,2,3,4,5].map(i=>`<rect class="t50-sh" style="animation-delay:${i*.5}s" x="${40+i*95}" y="${234+(i%3)*7}" width="${30+(i*13)%30}" height="1.6" fill="${i%2?"#ffd97a":c1}" opacity=".5"/>`).join("")}${bridge}
  <g><rect x="12" y="12" width="${Math.max(118,me.name.length*7.6+56)}" height="34" rx="9" fill="rgba(5,8,22,.66)" stroke="rgba(255,255,255,.18)"/><text x="22" y="27" font-size="11" font-weight="900" fill="#fff" letter-spacing=".5">${esc(me.name.toUpperCase())}</text><text x="22" y="40" font-size="8.5" fill="#c9d1e6">POP. ${pop.toLocaleString("en-US")} · ${esc(TLV50[L].toUpperCase())}</text></g></svg>`;
  return out;
}
function townHTML50(){
  const X=town(),L=tl50(),me=T(S.user),pts=tpts50(),nx=L>=10?1:(pts-L*22)/22,F=fin();
  const projects=Object.entries(CITY50).map(([k,[i,n,cost,tp,d]])=>{const own=city50(k)||(k==="statue"&&X.items.some(x=>x.k==="statue")),c=c50(cost);
    return `<div class="cp50 ${own?"own":""}"><span class="cp50-i">${i}</span><div class="cp50-t"><b>${esc(n)}</b><span>${esc(d)} · +${tp} town pts</span></div>${own?'<span class="tag good">Built</span>':`<button class="small-btn" data-act="city50" data-k="${k}" ${!F||F.bal<c?"disabled":""}>${M$(c)}</button>`}</div>`}).join("");
  return `<div class="panel town50" data-c="amber"><div class="t50-wrap">${townSVG50()}</div>
    <div class="t50-stats"><div><b>${L}<small>/10</small></b><span>${esc(TLV50[L])}</span></div><div><b>+${(Math.round((townBoost()+Math.max(0,L-6)*.006)*1000)/10)}%</b><span>Recruiting</span></div><div><b>${X.items.length+Object.keys((p50().city)||{}).length}</b><span>Landmarks</span></div></div>
    <div class="t50-bar"><i style="width:${Math.round(clamp(nx,0,1)*100)}%"></i></div><p class="sub" style="margin:4px 0 0">${L>=10?"The town is maxed out. It's a basketball capital.":`${Math.ceil((L+1)*22-pts)} town points to level ${L+1} (${esc(TLV50[L+1])}). Wins, March runs and city projects all count.`}</p></div>
  <div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>🏗️ City projects</h3>${F?`<span class="tag amber">Budget ${M$(F.bal)}</span>`:""}</div><p class="muted" style="font-size:13px">Pay from the athletic budget to build up the town. Each one shows up on the skyline and adds town points (a bigger town helps recruiting).</p><div class="cp50-l">${projects}</div></div>
  ${X.items.length?`<div class="panel"><h3>📰 Around town</h3><div class="news">${X.items.map(i=>`<div>${TOWN_ITEMS[i.k].i} ${esc(i.t)}${TOWN_ITEMS[i.k].bad?' <span class="tag bad">Bad sign</span>':""}</div>`).join("")}</div></div>`:""}`;
}

// ---------- spending panels ----------
function spendHTML50(){
  const F=fin();if(!F)return "";const P=p50();
  const card=(act,k,[i,n,d,costs],lvl,yearly)=>{const max=costs.length,done=lvl>=max,c=done?0:c50(costs[lvl]);
    return `<div class="sp50 ${done?"own":""}"><div class="sp50-h"><span class="sp50-i">${i}</span><div><b>${esc(n)}</b>${max>1?`<span class="sp50-lv">${Array.from({length:max},(_,j)=>`<i class="${j<lvl?"on":""}"></i>`).join("")}</span>`:""}</div></div>
      <p>${esc(d)}</p>${done?`<span class="tag good">${yearly?"✓ Done":"✓ Built"}</span>`:`<button class="small-btn" data-act="${act}" data-k="${k}" ${F.bal<c?"disabled":""}>${yearly?(lvl?"Give more":"Spend"):(lvl?"Upgrade":"Build")} · ${M$(c)}</button>`}</div>`};
  return `<div class="panel sp50w" data-c="good"><div class="row" style="justify-content:space-between"><h3>💸 Spend it</h3><span class="tag amber">Balance ${M$(F.bal)}</span></div>
    <p class="muted" style="font-size:13px">Big builds are permanent. Season spends reset every year. Want to build up the town? See <button class="linkbtn" data-act="tab" data-t="town">City projects</button>.</p>
    <h4 class="sp50-sub">Big builds</h4><div class="sp50-g">${Object.entries(BUILD50).map(([k,v])=>card("build50",k,v,P.b[k]||0,false)).join("")}</div>
    <h4 class="sp50-sub">This season</h4><div class="sp50-g">${Object.entries(YEAR50).map(([k,v])=>card("year50",k,v,P.y[k]||0,true)).join("")}</div></div>`;
}

function patch50(){
  hhHTML=function(){try{return hhHTML50()}catch(e){return ""}};
  townHTML=function(){try{return townHTML50()}catch(e){return `<div class="panel"><p class="muted">Town unavailable.</p></div>`}};
  const fh=finHTML;finHTML=function(){const h=fh();try{if(!fin())return h;const k='<div class="panel" data-c="blue"><h3>🎟️';const i=h.indexOf(k),s=spendHTML50();return i>=0?h.slice(0,i)+s+h.slice(i):h+s}catch(e){return h}};
  const pc=prospectChance;prospectChance=function(pos,st){const v=pc(pos,st);try{if(st===2||!G25())return v;return Math.round(clamp(v+recB50(),.04,REC_CAP[st])*100)/100}catch(e){return v}};
  const dm=demand;demand=function(){return clamp(dm()+(bl50("board")?.04:0),.3,1.2)};
  const fo=fatigueOf;fatigueOf=function(id,day){const f=fo(id,day);try{if(f&&id===S.user&&bl50("jet"))return {pen:f.pen*.5,why:f.why}}catch(e){}return f};
  const ng=newGame;newGame=function(gm,txt){const g=ng(gm,txt);try{if(G25()&&g.home===S.user&&!g.neutral){if(bl50("board"))g.hfa*=1.08;if(S.phase==="regular"&&hhSet50().has(g.away))g.hfa*=1.1}}catch(e){}return g};
  const pr=playRound;playRound=function(r){const n0=S.results.length,ph=S.phase;const x=pr(r);try{if(G25()&&ph==="regular"){const u=S.user,hh=hhSet50();
      // Weekly recruiting drip from the visit suite and NIL collective.
      const drip=bl50("suite")*.25+yl50("nil")*.3;if(drip>0)rtBump50(drip);
      for(const g of S.results.slice(n0)){if(g.h!==u&&g.a!==u)continue;const o=g.h===u?g.a:g.h;if(!hh.has(o))continue;const won=(g.h===u)===(g.hs>g.as);
        if(g.h===u&&!g.neutral&&fin())ledAdd("tickets",hhBonus50(o));
        if(won){rtBump50(1.5);town().pts+=2;try{const q=quadOf(netOf(o)||200,g.h===u?"h":"a");if(q<=2)S.job.sec=clamp(S.job.sec+(q===1?2:1),0,100)}catch(e){}news(`🤝 Home-and-home win over ${T(o).name}. Recruits noticed, and the town is buzzing.`)}
        else town().pts=Math.max(0,town().pts-.5)}}}catch(e){}return x};
  const bo=beginOffseason;beginOffseason=function(){bo();try{if(!G25())return;const l=bl50("lab");if(l){let n=0;for(const p of T(S.user).roster)if(p.yr>=1&&rnd()<.3*l&&p.ovr<99){p.ovr++;n++}if(n)news(`🧬 The performance lab paid off: ${n} returning player${n>1?"s":""} got better this summer.`)}}catch(e){}};
  Object.assign(ACT,{
    build50(d){const P=p50(),k=d.k,B=BUILD50[k];if(!B)return;const l=P.b[k]||0;if(l>=B[3].length)return;const c=c50(B[3][l]);if(!pay50(c))return;P.b[k]=l+1;const t=T(S.user);
      if(k==="arena"){t.cap=Math.round(t.cap*1.12/10)*10;news(`🏟️ ${t.arena} expansion done: now seats ${t.cap.toLocaleString("en-US")}.`)}
      else if(k==="hof"){town().pts+=6;news(`🏛️ The ${t.name} Hall of Fame opens its doors.`)}
      else news(`${B[0]} ${B[1]}${B[3].length>1?` (level ${l+1})`:""} is done. Cost: ${M$(c)}.`);
      try{post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`${t.name} keep spending: ${B[1].toLowerCase()} is open. Arms race is on.`,tag:"Facilities",likes:clout(1)})}catch(e){}},
    year50(d){const P=p50(),k=d.k,Y=YEAR50[k];if(!Y)return;const l=P.y[k]||0;if(l>=Y[3].length)return;const c=c50(Y[3][l]);if(!pay50(c))return;P.y[k]=l+1;
      if(k==="mm"){town().pts+=5;news("🎉 Midnight Madness was a show: fireworks, a dunk contest, a packed house.");try{post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`${T(S.user).name}'s Midnight Madness just broke the internet.`,tag:"Viral",likes:clout(2)})}catch(e){}}
      else if(k==="camp"){rtBump50(3);news("🏕️ The elite camp was packed with top recruits. Interest is up across your board.")}
      else news(`💰 You gave ${M$(c)} to the NIL collective. Recruits are hearing about it.`)},
    city50(d){const k=d.k,C=CITY50[k];if(!C||city50(k))return;if(k==="statue"&&town().items.some(x=>x.k==="statue"))return;const c=c50(C[2]);if(!pay50(c))return;p50().city[k]=S.season;town().pts+=C[3];news(`${C[0]} New in town: ${C[4].toLowerCase()}.`)},
  });
}
