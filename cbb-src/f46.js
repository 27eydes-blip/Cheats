// ===================== A DYNASTY YOU CAN SEE GROW =====================
// Program timeline with milestones and a dynasty level, an all-time starting five, jersey retirements that
// go up in the rafters, and program legends who come back for one big home game each season.

const LV47=[[0,"Building","The foundation is going in.",0],[4,"On the rise","People are starting to notice.",0],[10,"Contender","Expected to be in the mix every March.",0],[20,"Power program","A national brand. Recruits know the name.",0],[34,"Dynasty","The standard everybody else is chasing.",1],[60,"Blue-blood dynasty","One of the great runs in college basketball history.",3]];
function myHist47(){return (S.history||[]).filter(h=>h.team===S.user)}
function pts47(h){const r=h.result||"";let p=h.seed?1:0;if(h.champ===h.team)p+=10;else if(/Final Four|National Championship/.test(r))p+=5;else if(/Elite Eight/.test(r))p+=3;else if(/Sweet 16/.test(r))p+=2;else if(/Second Round|Round of 32/.test(r))p+=1;
  if(h.confChamp)p+=2;if(h.regChamp)p+=1;if(h.w>=30)p+=1;return p}
function level47(){const H=myHist47(),P=H.reduce((s,h)=>s+pts47(h),0),ti=H.filter(h=>h.champ===h.team).length;let i=0;for(let k=0;k<LV47.length;k++)if(P>=LV47[k][0]&&ti>=LV47[k][3])i=k;const nx=LV47[i+1];
  // Dynasty status has to be won in April: points alone stop at "Power program" until the banners come.
  const need=nx&&nx[3]>ti?nx[3]-ti:0;return {i,P,n:LV47[i][1],d:LV47[i][2],nx,need,pct:nx?Math.max(0,Math.min(100,Math.round((P-LV47[i][0])/(nx[0]-LV47[i][0])*100))):100}}

// Career with your program only.
function career47(a){const car=(a.car||[]).filter(r=>r.t===S.user);const sum=i=>car.reduce((x,r)=>x+(r.s[i]||0),0);
  const AWR=x=>/Player of the Year/.test(x)&&!/Week/.test(x)?0:/First-team All-American|All-American/.test(x)?1:/Freshman of the Year|Defensive/.test(x)?2:/First-team All-/.test(x)?3:/All-/.test(x)?4:/Week/.test(x)?9:5;
  const gp=sum(0),pts=sum(2),reb=sum(9)+sum(10),ast=sum(11),aw=(a.aw||[]).slice().sort((x,y)=>AWR(x)-AWR(y)),yrs=car.map(r=>r.y);
  const sc=pts+reb*1.1+ast*1.4+aw.filter(x=>/All-American/.test(x)).length*260+aw.filter(x=>/Player of the Year/.test(x)&&!/Week/.test(x)).length*500+(a.draft&&a.draft.round===1?220:a.draft?90:0);
  return {gp,pts,reb,ast,aw,sc,yrs:yrs.length?`${seasonLabel(Math.min(...yrs)).slice(0,4)}–${String(Math.max(...yrs)).slice(2)}`:"",n:car.length}}
function legends47(){const seen=new Set(),out=[];for(const a of (S.alumni||[]).slice().reverse()){if(seen.has(a.id))continue;seen.add(a.id);const c=career47(a);if(c.gp>=20)out.push({a,c})}return out.sort((x,y)=>y.c.sc-x.c.sc)}

// ---------- All-time team ----------
function allTime47(){
  const pool=legends47();const cur=T(S.user).roster.map(p=>({a:p,c:career47(p),now:1})).filter(x=>x.c.gp>=20);
  const all=[...pool,...cur].sort((x,y)=>y.c.sc-x.c.sc);if(all.length<3)return "";
  const grp=p=>/PG|SG/.test(p.pos)?"G":/SF|PF/.test(p.pos)?"F":"C",need={G:2,F:2,C:1},five=[],used=new Set();
  for(const x of all){const g=grp(x.a);if(need[g]>0&&!used.has(x.a.id)){need[g]--;five.push(x);used.add(x.a.id)}if(five.length===5)break}
  for(const x of all){if(five.length>=5)break;if(!used.has(x.a.id)){five.push(x);used.add(x.a.id)}}
  const six=all.find(x=>!used.has(x.a.id)),me=T(S.user),ret=new Set((S.retired||[]).filter(r=>r.team===S.user).map(r=>r.n));
  const card=(x,tag)=>`<button class="at47-p" ${x.now?`data-act="player"`:""} data-id="${x.a.id}" ${x.now?"":"disabled"}><span class="pface">${faceSVG(x.a.n,me,56,{no:x.a.no,origin:originOf(x.a)})}</span><em>${tag||x.a.pos}</em><b>${esc(x.a.n)}${ret.has(x.a.n)?" 🎽":""}</b><small>${x.c.yrs}${x.now?" · current":""}</small><span>${x.c.pts} pts · ${x.c.reb} reb · ${x.c.ast} ast</span>${x.c.aw.length&&!/Week/.test(x.c.aw[0])?`<i>${esc(x.c.aw[0])}</i>`:""}</button>`;
  return `<div class="panel at47"><div class="row" style="justify-content:space-between"><h3>All-time team</h3><span class="sub">Your era at ${esc(me.name)}</span></div>
    <div class="at47-g">${five.map(x=>card(x)).join("")}${six?card(six,"6th man"):""}</div><p class="sub">Ranked on what they did in your uniform: points, rebounds, assists, awards and draft position.</p></div>`;
}

// ---------- Program timeline ----------
function milestones47(){
  const H=myHist47(),ms=[],first=(k,y,i,t)=>{if(!ms.some(m=>m.k===k))ms.push({k,y,i,t})};let wins=0;const marks=[100,200,300,400,500,750,1000];
  for(const h of H){const r=h.result||"";const prev=wins;wins+=h.w;
    if(h.seed)first("bid",h.season,"🎟️",`First NCAA Tournament bid as a No. ${h.seed} seed`);
    if(/Second Round|Round of 32|Sweet 16|Elite Eight|Final Four|National Championship/.test(r)||h.champ===h.team)first("win",h.season,"✅","First NCAA Tournament win");
    if(/Sweet 16|Elite Eight|Final Four|National Championship/.test(r)||h.champ===h.team)first("s16",h.season,"🍬","First Sweet 16");
    if(/Final Four|National Championship/.test(r)||h.champ===h.team)first("ff",h.season,"🏟️","First Final Four");
    if(h.champ===h.team){const n=H.filter(x=>x.champ===x.team&&x.season<=h.season).length;ms.push({k:"t"+h.season,y:h.season,i:"🏆",t:n===1?"National champions":`National title No. ${n}`,big:1})}
    if(h.confChamp)first("conf",h.season,"✂️","First conference tournament title");
    if(h.regChamp)first("reg",h.season,"🛡️","First regular-season conference title");
    if(h.w>=30)first("w30",h.season,"🔥",`First 30-win season (${h.w}-${h.l})`);
    if(h.rank===1)first("r1",h.season,"☝️","Finished No. 1 in the final poll");
    for(const m of marks)if(prev<m&&wins>=m)ms.push({k:"w"+m,y:h.season,i:"💯",t:`Win No. ${m} for the program under you`})}
  for(const r of (S.retired||[]).filter(r=>r.team===S.user&&r.season))ms.push({k:"ret"+r.no,y:r.season,i:"🎽",t:`No. ${r.no} retired · ${r.n}`});
  const dr=(S.alumni||[]).filter(a=>a.draft&&a.draft.round===1&&(a.car||[]).some(r=>r.t===S.user)).sort((a,b)=>a.until-b.until)[0];if(dr)ms.push({k:"nba",y:dr.until,i:"🏀",t:`First first-round pick: ${dr.n} (No. ${dr.draft.pick})`});
  return ms.sort((a,b)=>a.y-b.y);
}
function timeline47(){
  const H=myHist47();if(!H.length||!G25())return "";const L=level47(),ms=milestones47();
  const yrs=H.map(h=>{const r=h.result||"",cls=h.champ===h.team?"t":/Final Four|National Championship/.test(r)?"f":/Elite|Sweet/.test(r)?"s":h.seed?"b":"m";
    return `<div class="tl47-y ${cls}" title="${esc(r)}"><b>${String(h.season).slice(2)}</b><i style="height:${Math.max(8,Math.round(h.w/36*56))}px"></i><span>${h.w}-${h.l}</span></div>`}).join("");
  return `<div class="panel tl47"><div class="tl47-lv"><span class="eyebrow">Program status</span><h3>${esc(L.n)}</h3><p class="sub">${esc(L.d)}</p>
      <div class="tl47-bar"><i style="width:${L.pct}%"></i></div><small class="sub">${L.nx?`${L.P>=L.nx[0]&&L.need?`Points are there. “${L.nx[1]}” needs ${L.need} national title${L.need>1?"s":""}${L.nx[3]>1?` (${L.nx[3]} total)`:""}.`:`${Math.max(0,L.nx[0]-L.P)} more program points to “${L.nx[1]}”${L.need?` plus ${L.need} national title${L.need>1?"s":""}`:""}.`} Titles 10 · Final Four 5 · Elite Eight 3 · Sweet 16 2 · bid 1 · league titles 1–2.`:"The top of the mountain."}</small></div>
    <div class="tl47-ys" aria-label="Season by season">${yrs}</div><div class="tl47-k"><span class="t">Title</span><span class="f">Final Four</span><span class="s">S16/E8</span><span class="b">NCAA</span><span class="m">Missed</span></div>
    ${ms.length?`<div class="tl47-ms">${ms.slice().reverse().map(m=>`<div class="${m.big?"big":""}"><span>${m.i}</span><b>${esc(m.t)}</b><small>${seasonLabel(m.y)}</small></div>`).join("")}</div>`:`<p class="sub">Milestones show up here as you hit them: first bid, first Sweet 16, first banner.</p>`}</div>`;
}

// ---------- Jersey retirement ----------
function retireCands47(){const done=new Set((S.retired||[]).filter(r=>r.team===S.user).map(r=>r.n));
  return legends47().filter(({a,c})=>a.until===S.season&&!done.has(a.n)&&!(S.rj47no||[]).includes(a.id)&&(c.aw.some(x=>/All-American/.test(x)||(/Player of the Year/.test(x)&&!/Week/.test(x)))||c.pts>=1500||(c.pts>=1100&&a.draft&&a.draft.round===1)))}
function retireHTML47(){
  if(!G25()||S.phase!=="offseason")return "";const x=retireCands47()[0];if(!x)return "";const {a,c}=x,me=T(S.user);
  return `<div class="rj47" role="dialog" aria-label="Retire a jersey"><div class="rj47-in" style="--c1:${me.c1};--c2:${me.c2}"><span class="eyebrow">Jersey retirement</span>
    <div class="rj47-j"><span>${esc(a.n.split(" ").pop().toUpperCase())}</span><b>${a.no}</b></div><h2>Retire No. ${a.no}?</h2>
    <p>${esc(a.n)} ${c.yrs?`(${c.yrs})`:""} finished with ${c.pts} points, ${c.reb} rebounds and ${c.ast} assists in ${c.gp} games for ${esc(me.name)}.${c.aw.length?` ${esc(c.aw.filter(x=>!/Week/.test(x)).slice(0,3).join(", "))}${c.aw.some(x=>!/Week/.test(x))?".":""}`:""}</p>
    <p class="sub">The number goes up in the rafters at ${esc(me.arena)}. Nobody wears it again. Recruits will see it on every visit.</p>
    <div class="row" style="justify-content:center"><button class="btn ghost" data-act="rj47" data-id="${a.id}" data-v="0">Not this one</button><button class="btn big" data-act="rj47" data-id="${a.id}" data-v="1">🎽 Raise it to the rafters</button></div></div></div>`;
}

// ---------- Legends return ----------
function pickLegend47(){
  if(!G25())return;if(S.lg47&&S.lg47.s===S.season)return;const L=legends47().filter(x=>x.a.until<S.season&&x.c.sc>=700&&!(S.lg47h||[]).slice(-2).includes(x.a.id));
  S.lg47={s:S.season,id:L.length?L[0].a.id:null,done:0};if(L.length)S.lg47h=(S.lg47h||[]).concat(L[0].a.id).slice(-6);
}
function legendTonight47(g){const X=S.lg47;if(!X||X.s!==S.season||X.id==null||X.done||!g||g.h!==S.user||g.neutral||S.phase!=="regular")return null;
  const why=bigWhy43(g);if(!why)return null;const a=(S.alumni||[]).find(x=>x.id===X.id);return a?{a,c:career47(a)}:null}
function legendLine47(L){const {a,c}=L,pro=a.draft?` Now in the NBA after going No. ${a.draft.pick} in the draft.`:/overseas|pro/i.test(a.left||"")?" Back from playing overseas.":"";return `🌟 Legend in the building: ${a.n} (${c.yrs}) is back at ${T(S.user).arena} tonight. ${c.pts} career points.${pro} He'll address the team before tip.`}

function patch46(){
  const th=tabHistory;tabHistory=function(){const h=th();if(!G25())return h;try{return timeline47()+allTime47()+h}catch(e){return h}};
  const tt=tabTrophies;tabTrophies=function(){const h=tt();if(!G25())return h;try{const rr=(S.retired||[]).filter(r=>r.team===S.user);return h+(rr.length?`<div class="panel"><h3>Retired numbers</h3><div class="rj47-list">${rr.map(r=>`<div class="rj47-j sm" style="--c1:${T(S.user).c1};--c2:${T(S.user).c2}"><span>${esc(r.n.split(" ").pop().toUpperCase())}</span><b>${r.no}</b><small>${r.season?seasonLabel(r.season):""}</small></div>`).join("")}</div></div>`:"")}catch(e){return h}};
  Object.assign(ACT,{rj47(d){const id=+d.id,a=(S.alumni||[]).find(x=>x.id===id);S.rj47no=(S.rj47no||[]).concat(id);if(d.v==="1"&&a){S.retired=(S.retired||[]).concat({n:a.n,no:a.no,season:S.season,team:S.user});
    news(`🎽 ${T(S.user).name} retire No. ${a.no}. ${a.n}'s jersey goes up in the rafters at ${T(S.user).arena}.`);if(typeof post==="function")try{post({h:`@${T(S.user).abbr}Hoops`,n:T(S.user).name,txt:`No. ${a.no} will never be worn again. Forever ${a.n}. 🎽`,tag:"Program"})}catch(e){}}}});
  const ss0=startSeason;startSeason=function(y){const x=ss0.apply(this,arguments);try{pickLegend47()}catch(e){}return x};
  const pv=previewHTML43;previewHTML43=function(){const h=pv();try{const g=userGame(),L=h&&legendTonight47(g);if(L)return h.replace('<span class="eyebrow">Storylines</span>',`<span class="eyebrow">Storylines</span><div class="lg47">${esc(legendLine47(L))}</div>`)}catch(e){}return h};
  // The legend's visit gives the building a jolt and the locker room a lift, then is remembered.
  const pr=playRound;playRound=function(r){let L=null,g=null;try{g=userGame();if(S.phase!=="regular"||!S.lg47)throw 0;L=legendTonight47(g);if(L&&S.ss&&S.ss.team===S.user)S.ss.energy=Math.min(100,S.ss.energy+6)}catch(e){}
    const x=pr(r);try{if(L){S.lg47.done=1;const rz=S.results.filter(z=>z.h===S.user&&z.a===g.a).pop(),won=!!rz&&rz.hs>rz.as;news(`🌟 ${L.a.n} returned to ${T(S.user).arena} and spoke to the team before the game. ${won?"They sent him home happy.":"The result didn't follow, but the building was electric."}`);
      for(const p of T(S.user).roster.filter(p=>p.pos===L.a.pos).slice(0,2))try{chap44(p.id,"🌟",`${L.a.n}, a program legend at ${p.pos}, pulled him aside before the game.`,"lg"+S.season)}catch(e){}}}catch(e){}return x};
  const ro=renderOff;renderOff=function(){const x=ro.apply(this,arguments);try{if(typeof app!=="undefined"&&app.insertAdjacentHTML&&!(S.off&&S.off.cere)){const o=retireHTML47();if(o)app.insertAdjacentHTML("beforeend",o)}}catch(e){}return x};
  const rh=renderHub;renderHub=function(){rh();try{if(!G25()||typeof app==="undefined"||!app.querySelector)return;
    if(S.tab==="home"&&!S.pv&&!S.fs39){
      const g=userGame(),L=legendTonight47(g),hm=app.querySelector(".hubmain");if(L&&hm&&!hm.querySelector(".lg47c")){const at=hm.querySelector(".fx41,.ff46");const html=`<div class="panel lg47c"><span class="pface">${faceSVG(L.a.n,T(S.user),48,{no:L.a.no,origin:originOf(L.a)})}</span><div><span class="eyebrow">Next home game</span><b>${esc(L.a.n)} comes home</b><p class="sub">${esc(L.c.yrs)} · ${L.c.pts} points in your uniform. A program legend will be in the building for the next game. The students will be loud.</p></div></div>`;at?at.insertAdjacentHTML("afterend",html):hm.insertAdjacentHTML("afterbegin",html)}}}catch(e){}};
}
// "More from around the game" on Home is only built when it's opened, which keeps Home light.
if(typeof document!=="undefined"&&document.addEventListener)document.addEventListener("toggle",e=>{const d=e.target;if(!d||!d.classList||!d.classList.contains("moreh")||!S)return;const o=d.open;if(!!S.moreH===o)return;S.moreH=o;if(o)render()},true);
