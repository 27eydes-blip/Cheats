// ===================== MARCH: A REAL BRACKET, FINAL FOUR WEEK, ONE SHINING MOMENT =====================
// The Bracket page opens on an actual bracket that fills in round by round. If you reach the Final Four,
// Home becomes Final Four week. Win it all and you get the montage, the nets and the Most Outstanding Player.

const RD46=["","Round of 64","Round of 32","Sweet 16","Elite Eight","Final Four","Title"];
function gcard46(g,k){
  const N=S.ncaa,u=S.user;if(!g)return `<div class="bk46-g tbd"><div><span>—</span><b>TBD</b></div><div><span>—</span><b>TBD</b></div></div>`;
  const done=g.hs!=null,row=(id,sc,win)=>{const t=T(id);return `<div class="${win?"w":done?"l":""} ${id===u?"me":""}"><span>${N.seed[id]??""}</span><b>${badge(t)}</b><em>${done?sc:""}</em></div>`};
  return `<div class="bk46-g ${done?"":"live"} ${g.h===u||g.a===u?"mine":""}">${!done?`<small>Next up</small>`:""}${row(g.h,g.hs,done&&g.winner===g.h)}${row(g.a,g.as,done&&g.winner===g.a)}</div>`;
}
function region46(r){
  const cols=[];for(let k=1;k<=4;k++){const per=8>>(k-1),gs=roundGames(k)||[];const list=Array.from({length:per},(_,i)=>gs[r*per+i]||null);cols.push(`<div class="bk46-c"><span class="bk46-h">${RD46[k]}</span>${list.map(g=>gcard46(g,k)).join("")}</div>`)}
  return `<div class="bk46-r">${cols.join("")}</div>`;
}
function ffHTML46(){
  const N=S.ncaa;const semis=roundGames(5)||[],fin=(roundGames(6)||[])[0];
  const e8=[0,1,2,3].map(r=>(N.games[4]||[])[r]);
  const champ=N.champ!=null?T(N.champ):null;
  return `<div class="bk46-ff"><div class="bk46-c"><span class="bk46-h">Final Four · ${esc(N.site||"")}</span>${[0,1].map(i=>gcard46(semis[i]||null,5)).join("")}</div><div class="bk46-c"><span class="bk46-h">National Championship</span>${gcard46(fin||null,6)}${champ?`<div class="bk46-champ" style="--c1:${champ.c1}">🏆 ${esc(champ.name)}</div>`:""}</div>
    <div class="bk46-c bk46-reg"><span class="bk46-h">Region champions</span>${e8.map((g,r)=>`<div class="bk46-rc"><small>${REGIONS[r]}</small>${g&&g.hs!=null?`${badge(T(g.winner))} <b>${esc(T(g.winner).abbr)}</b> <span class="sub">(${N.seed[g.winner]})</span>`:'<span class="sub">TBD</span>'}</div>`).join("")}</div></div>`;
}
function bracketHTML46(){
  const N=S.ncaa;if(!N||!G25())return "";const u=S.user,mine=N.reg[u];const sel=S.bk46!=null?S.bk46:(mine!=null?mine:0);
  return `<div class="panel bk46"><div class="row" style="justify-content:space-between;align-items:center"><h3>🏀 ${S.season} NCAA Tournament</h3><span class="sub">${N.champ!=null?"Final":"Swipe the bracket →"}</span></div>
    <div class="aggr pt38 bk46-t">${REGIONS.map((n,r)=>`<button class="tab ${sel===r?"on":""}" data-act="bk46" data-k="${r}">${n}${mine===r?" ★":""}</button>`).join("")}<button class="tab ${sel===4?"on":""}" data-act="bk46" data-k="4">Final Four</button></div>
    <div class="bk46-s">${sel===4?ffHTML46():region46(sel)}</div></div>`;
}

// ---------- Final Four week ----------
function ffWeek46(){
  const N=S.ncaa,u=S.user;if(!N||S.phase!=="ncaa"||N.champ!=null||!G25())return "";
  const e8=N.games[4]||[];if(e8.length<4)return "";const ff=e8.map(g=>g.winner);const title=!!(N.games[5]&&N.games[5].length===2);
  const alive=title?N.games[5].map(g=>g.winner):ff;if(!alive.includes(u))return "";
  const my=S.results.filter(r=>r.type==="ncaa"&&(r.h===u||r.a===u)&&!/First Four/.test(r.label||""));
  const path=my.map(r=>{const o=r.h===u?r.a:r.h;return `<div class="ff46-p"><span class="sub">${esc((r.label||"").split(" · ")[0])}</span><span>beat (${N.seed[o]}) ${esc(T(o).name)}</span><b>${Math.max(r.hs,r.as)}-${Math.min(r.hs,r.as)}</b></div>`}).join("");
  // Title odds from head-to-head win chances on a neutral floor.
  const p=id=>{if(title){const o=alive.find(x=>x!==id);return winProb(id,o,true)}const semi=(N.cur||[]).find(g=>g.h===id||g.a===id);const o=semi?(semi.h===id?semi.a:semi.h):alive.find(x=>x!==id);const others=alive.filter(x=>x!==id&&x!==o);
    const pf=others.length===2?others.reduce((s,x,i)=>s+(i===0?winProb(x,others[1],true):winProb(x,others[0],true))*winProb(id,x,true),0):.5;return winProb(id,o,true)*pf};
  const me=T(u),q=["We're not done.","Nobody gave us a chance in November.","Forty minutes from a national title. Let's go get it.","These guys have earned every bit of this."][hsh43(S.season+"ff")%4];
  return `<div class="panel ff46" style="--c1:${me.c1};--c2:${me.c2}"><div class="ff46-top"><span class="eyebrow">${title?"National Championship · Monday night":"Final Four week"} · ${esc(N.site||"")}</span><h3>${title?`${esc(me.name)} play for it all`:`${esc(me.name)} are in the Final Four`}</h3></div>
    <div class="ff46-field">${alive.map(id=>`<div class="${id===u?"me":""}">${logo(T(id))}<b>(${N.seed[id]}) ${esc(T(id).abbr)}</b><span class="sub">${recStr(id)}</span><span class="ff46-o">${Math.round(p(id)*100)}% to win it all</span></div>`).join("")}</div>
    <p class="ff46-q">🎙️ Media day — ${S.coach&&S.coach.name?"Coach "+esc(S.coach.name):"You"}: "${q}"</p>
    <details class="ff46-path"><summary>Your road here</summary>${path}</details></div>`;
}

// ---------- One Shining Moment ----------
function osm46(){
  const N=S.ncaa,u=S.user;if(!N||N.champ!==u||!G25()||S.osm46===S.season)return "";
  const me=T(u),my=S.results.filter(r=>r.type==="ncaa"&&(r.h===u||r.a===u));const mp=S.mop46&&S.mop46.s===S.season?Object.entries(S.mop46.p).sort((a,b)=>b[1]-a[1])[0]:null,mop=mp&&PL[+mp[0]];
  const conf=Array.from({length:40},(_,i)=>`<i style="left:${(i*2.5+Math.random()*2).toFixed(1)}%;--d:${(Math.random()*1.4).toFixed(2)}s;--r:${Math.round(Math.random()*360)}deg;background:${[me.c1,me.c2,"#ffd34d","#fff"][i%4]}"></i>`).join("");
  return `<div class="osm46" role="dialog" aria-label="National champions"><div class="cele confetti" aria-hidden="true">${conf}</div><div class="osm46-in" style="--c1:${me.c1};--c2:${me.c2}">
    <span class="eyebrow">One Shining Moment · ${esc(N.site||"")}</span>${logo(me,"osm46-l")}<h1>National Champions</h1><b class="osm46-t">${esc(me.name)} · ${seasonLabel(S.season)}</b>
    <div class="osm46-m">${my.map((r,i)=>{const o=r.h===u?r.a:r.h;return `<div style="--i:${i}"><span>${esc((r.label||"").split(" · ")[0])}</span><b>${Math.max(r.hs,r.as)}-${Math.min(r.hs,r.as)}</b><span>vs (${N.seed[o]}) ${esc(T(o).abbr)}</span></div>`}).join("")}</div>
    ${mop?`<div class="osm46-mop"><span class="pface">${faceSVG(mop.n,me,44,{no:mop.no,origin:originOf(mop)})}</span><div><small>Most Outstanding Player</small><b>${esc(mop.n)}</b><span>${mp[1]} points in the tournament</span></div></div>`:""}
    <p class="osm46-n">✂️ The ladder goes up. ${esc(starters(me).map(p=>p.n.split(" ").pop()).slice(0,3).join(", "))} and the seniors cut down the nets. ${S.coach&&S.coach.name?"Coach "+esc(S.coach.name)+" takes":"You take"} the last strand.</p>
    <button class="btn big" data-act="osm46">Soak it in</button></div></div>`;
}

function patch45(){
  const tb=tabBracket;tabBracket=function(){const N=S.ncaa;if(!N||!G25())return tb();try{const f4=roundGames(0)||[];
    return `${bcPanel()}${N.champ!=null?champHero(false):""}${bracketHTML46()}${f4.length?`<div class="panel"><h3>First Four · Dayton</h3><div class="ffour">${f4.map(g=>bGame(g)).join("")}</div></div>`:""}`}catch(e){return tb()}};
  Object.assign(ACT,{bk46(d){S.bk46=+d.k},osm46(){S.osm46=S.season}});
  const pr=playRound;playRound=function(r){const ph=S.phase;const x=pr(r);try{if(G25()&&ph==="ncaa"){const L=S.lastGame,u=S.user;if(L&&(L.home===u||L.away===u)&&!L._mop46){L._mop46=1;if(!S.mop46||S.mop46.s!==S.season)S.mop46={s:S.season,p:{}};for(const p of T(u).roster){const b=L.box[p.id];if(b)S.mop46.p[p.id]=(S.mop46.p[p.id]||0)+Math.round(b.pts)}}}}catch(e){}return x};
  const md=midHTML;midHTML=function(force){if(!force&&S&&S.phase!=="regular")return "";return md(force)};
  const rh=renderHub;renderHub=function(){rh();try{if(!G25()||typeof app==="undefined"||!app.querySelector)return;
    if(S.tab==="bracket"){const bk=app.querySelector(".bk46"),tc=app.querySelector(".tcent");if(bk&&tc&&tc.compareDocumentPosition(bk)&4)tc.before(bk)}
    if(S.tab==="home"){const f=ffWeek46();const hm=app.querySelector(".hubmain");if(f&&hm){const fx=hm.querySelector(".fx41");(fx||hm).insertAdjacentHTML(fx?"afterend":"afterbegin",f)}
      const o=osm46();if(o&&!S.fs39)app.insertAdjacentHTML("beforeend",o)}}catch(e){}};
}
