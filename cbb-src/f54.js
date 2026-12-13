// ===================== ARENAS ON GAME DAY =====================
// The arena shows up where the games happen: behind live games (the video board carries the live score and the
// crowd gets louder on runs), at the top of the pregame show (road buildings look like their own place), and on
// the final-score sheet (with a court storm after a big home upset). Theme nights dress the crowd, March and
// conference-tournament sites get their own neutral-floor look, and a naming-rights deal puts the sponsor on the board.

// Fans pouring onto the floor.
function storm54(P,R,col){
  let h="";for(let i=0;i<70;i++){const u=.06+R()*.88,v=.08+R()*.86,[x,y]=P(u,v),s=1.1+v*.7,c=R()<.75?col[0]:R()<.5?col[1]:"#e9edf7";
    h+=`<g class="ar54-fan" style="animation-delay:${(R()*1.6).toFixed(2)}s"><rect x="${(x-3.4*s).toFixed(1)}" y="${(y-9*s).toFixed(1)}" width="${(6.8*s).toFixed(1)}" height="${(9*s).toFixed(1)}" rx="${(2.4*s).toFixed(1)}" fill="${c}"/><circle cx="${x.toFixed(1)}" cy="${(y-11.5*s).toFixed(1)}" r="${(2.6*s).toFixed(1)}" fill="${["#f1c7a0","#c68a5c","#8d5a3b","#e0ac7e","#5c3a26"][i%5]}"/>${i%4===0?`<line x1="${(x+3*s).toFixed(1)}" y1="${(y-8*s).toFixed(1)}" x2="${(x+6*s).toFixed(1)}" y2="${(y-16*s).toFixed(1)}" stroke="${c}" stroke-width="${(2*s).toFixed(1)}" stroke-linecap="round"/>`:""}</g>`}
  return `<g class="ar54-storm">${h}</g>`;
}

// Which building a game is in, and how it should look tonight.
function venue54(home,away,neutral,type,label,k){
  const u=S.user,H=T(home),A=T(away);
  if(neutral){
    const hs=hashN(String(label||"")+home+away),N=S.ncaa,lbl=String(label||"");
    if(type==="ncaa"){
      const FS=N&&N.site||FF_SITES[Math.max(0,S.season-2027)%FF_SITES.length],rd=lbl.split(" · ")[0]||"NCAA Tournament",ff=/Final Four|Championship/i.test(lbl),site=ff?FS:(lbl.split(" · ")[1]||"").replace(" Region","")+" Regional";
      const t={id:9100+hs%500,abbr:"MARCH",name:"March Madness",arena:ff?`${FS} Dome`:`${site} Site`,c1:"#0c2d6b",c2:"#ffffff",pres:5,crowd:ff?15:12,hfa:3,conf:H.conf};
      return [t,{k,fake:true,mix:[H.c1,A.c1],court:{wood:"natural",paint:"#0c2d6b",logo:ff?"FINAL 4":"MARCH",base:rd.toUpperCase()},ribbon:Array(4).fill("MARCH MADNESS   ★   "+rd.toUpperCase()).join("   ★   "),side:ff?`${FS} · Final Four`:`${rd} · ${site}`,led:"SURVIVE · AND · ADVANCE",bunting:true,jumbo:[rd.toUpperCase().slice(0,18),`${H.abbr} vs ${A.abbr}`],fill:1}];
    }
    if(type==="ctourn"||/Tournament/i.test(lbl)){
      const cn=CONFS[H.conf]||"Conference";
      const t={id:9700+hs%200,abbr:"CONF",name:cn,arena:`${cn} Tournament`,c1:"#22304f",c2:"#ffd45c",pres:4,crowd:11,hfa:3,conf:H.conf};
      return [t,{k,fake:true,mix:[H.c1,A.c1],court:{wood:"natural",paint:"#22304f",logo:cn.toUpperCase().slice(0,10),base:(cn+" Tournament").toUpperCase()},ribbon:Array(4).fill((cn+" Tournament").toUpperCase()).join("   ★   "),side:`${cn} Tournament`,led:"WIN · AND · ADVANCE",jumbo:[cn.toUpperCase().slice(0,16),`${H.abbr} vs ${A.abbr}`],fill:.85}];
    }
    const t={id:9900+hs%90,abbr:"NEUTRAL",name:"Neutral site",arena:lbl||"Neutral site",c1:"#273a5c",c2:"#e9edf7",pres:3,crowd:9,hfa:2,conf:H.conf};
    return [t,{k,fake:true,mix:[H.c1,A.c1],court:{wood:"natural",paint:"#273a5c",logo:"⚡",base:(lbl||"NEUTRAL SITE").toUpperCase().slice(0,24)},jumbo:[`${H.abbr} vs ${A.abbr}`,lbl.toUpperCase().slice(0,26)],fill:.7}];
  }
  const o={k};
  if(away===u)o.visit=A.c1;
  if(home===u&&S.ss&&S.ss.team===u&&S.ss.theme){const th=S.ss.theme[`${home}-${away}-${label}`];if(th)o.theme=th}
  return [H,o];
}
const HYPE54=["🤫 The building has gone quiet","🔉 The crowd is into it","🔊 It's getting loud in here","📣 The building is SHAKING"];
function hype54(g){
  if(g.neutral){const d=Math.abs(g.score[g.home]-g.score[g.away]);return g.half>=2&&g.clock<180&&d<=5&&!g.over?3:d<=8?2:1}
  const h=g.home,a=g.away,run=g.run||{p:0},d=g.score[h]-g.score[a];
  if(g.over)return d>0?3:0;
  if(run.t===h&&run.p>=8)return 3;if(run.t===a&&run.p>=8)return 0;
  if(g.half>=2&&g.clock<150&&Math.abs(d)<=5)return 3;
  if(run.t===h&&run.p>=5)return 2;if(d<=-15)return 0;
  return (g.mom||0)>.35?2:1;
}
const crop54=s=>s.replace('viewBox="0 0 900 500"','viewBox="0 28 900 312" preserveAspectRatio="xMidYMid slice"');

// Live games: the arena sits above the floor, the board shows the score, the crowd reacts.
function liveArena54(W){
  if(!app.querySelector)return;const root=app.querySelector(".wview");if(!root)return;
  const g=W.g,storm=!!(g.over&&W.stormed),key=W.key+"|"+W.kind+(storm?"|s":"");
  let el=root.querySelector(".ar54");
  if(!el||el.dataset.k!==key){
    const [t,o]=venue54(g.home,g.away,g.neutral,g.type,g.label,"lv");
    let svg=arenaSVG53(t,Object.assign(o,{jumbo:["",""],storm:storm?[T(g.home).c1,T(g.home).c2||"#fff"]:null}));
    if(!storm)svg=crop54(svg);
    if(el)el.remove();
    const cw=root.querySelector(".courtwrap");if(!cw)return;
    cw.insertAdjacentHTML("beforebegin",`<div class="ar54 ar54-live${storm?" st":""}" data-k="${esc(key)}"><div class="ar54-sv">${svg}</div><div class="ar54-cap"></div></div>`);
    el=root.querySelector(".ar54");
  }
  const h=T(g.home),a=T(g.away),lv=hype54(g);
  const j1=`${a.abbr} ${g.score[g.away]}  ·  ${h.abbr} ${g.score[g.home]}`,j2=g.over?"FINAL":g.clock<=0?`END ${periodName(g.half).toUpperCase()}`:`${periodName(g.half).toUpperCase()} · ${mmss(g.clock)}`;
  const s1=el.querySelector(".ar54-j1"),s2=el.querySelector(".ar54-j2");if(s1&&s1.textContent!==j1)s1.textContent=j1;if(s2&&s2.textContent!==j2)s2.textContent=j2;
  if(el.dataset.h!==String(lv))el.dataset.h=lv;
  const cap=storm?"🏃 COURT STORM! The students are on the floor.":g.neutral&&g.type==="ncaa"?`🏀 ${HYPE54[lv].slice(3)} · Tournament crowd`:HYPE54[lv];
  const c=el.querySelector(".ar54-cap");if(c&&c.textContent!==cap)c.textContent=cap;
}

// Pregame show: the building you're walking into.
function previewArena54(g){
  const u=S.user,[t,o]=venue54(g.h,g.a,g.neutral,g.type,g.label,"pv"),cr=crowdOf(t),road=g.a===u&&!g.neutral;
  const rk=(()=>{if(g.neutral||o.fake)return "";const all=S.teams.slice().sort((x,y)=>crowdOf(y)-crowdOf(x)||y.hfa-x.hfa),i=all.findIndex(x=>x.id===t.id);return i>=0&&i<25?`No. ${i+1} toughest place to play`:""})();
  const note=g.neutral?(g.type==="ncaa"?"Neutral floor. Both fan bases came to make noise.":"Neutral floor."):road?(cr>=13?"One of the loudest buildings in the country. Weather the first five minutes.":cr>=9?"A good home crowd. Quiet them early.":"A small crowd. Bring the energy yourself."):(o.theme?`${(THEMES.find(x=>x[0]===o.theme)||[0,"Theme night"])[1]} tonight. The whole building is dressed for it.`:cr>=13?"Your building will be rocking.":"Home floor. Make it count.");
  return `<div class="ar54 ar54-pv"><div class="ar54-sv">${crop54(arenaSVG53(t,o))}</div><div class="ar54-pc"><b>🏟️ ${esc(t.arena)}</b><span>${g.neutral?"Neutral site":road?`Road · ${esc(t.name)}`:"Home"}${o.fake?"":` · Crowd ${cr}/15`}${rk?` · ${rk}`:""}</span><small>${esc(note)}</small></div></div>`;
}

// Final-score sheet.
function finalArena54(L){
  const u=S.user,won=L.score[u]>L.score[L.home===u?L.away:L.home],type=L.type||(/NCAA|Round of|Sweet|Elite|Final Four|Championship/.test(L.label||"")&&S.phase==="ncaa"?"ncaa":S.phase==="ctourn"?"ctourn":"");
  const [t,o]=venue54(L.home,L.away,L.neutral,type,L.label,"fs");
  let st=false;try{st=stormCheck({h:L.home,a:L.away,neutral:L.neutral,winner:won?u:(L.home===u?L.away:L.home),type})}catch(e){}
  o.jumbo=[`${T(L.away).abbr} ${L.score[L.away]} · ${T(L.home).abbr} ${L.score[L.home]}`,`FINAL${L.ot?` · ${L.ot>1?L.ot:""}OT`:""}`];
  o.led=won?"WIN · WIN · WIN":"FINAL · FINAL · FINAL";
  if(st)o.storm=[T(u).c1,T(u).c2||"#fff"];
  const svg=arenaSVG53(t,o);
  return `<div class="ar54 ar54-fs${st?" st":""}" data-h="${won&&L.home===u?3:won?2:0}"><div class="ar54-sv">${st?svg:crop54(svg)}</div>${st?`<div class="ar54-cap">🏃 COURT STORM! ${esc(S.ss&&S.ss.team===u?S.ss.name:T(u).name+" students")} are on the floor.</div>`:""}</div>`;
}

function patch54(){
  const rw=renderWatch;renderWatch=function(){rw();try{if(WATCH&&G25()&&!isMP())liveArena54(WATCH)}catch(e){}};
  const pv=previewHTML43;previewHTML43=function(){let h=pv();try{if(h&&G25()&&!isMP()){const g=userGame(),i=h.indexOf('<div class="pg43-mu">');if(g&&i>0)h=h.slice(0,i)+previewArena54(g)+h.slice(i)}}catch(e){}return h};
  const fs=fsHTML39;fsHTML39=function(){let h=fs();try{if(h&&G25()&&!isMP()){const L=S.lastGame,i=h.indexOf('<div class="fs39-sc">');if(L&&i>0)h=h.slice(0,i)+finalArena54(L)+h.slice(i)}}catch(e){}return h};
}
