// ===================== DYNASTY DRAMA: program status, commitment ceremonies, draft night,
// breaking-news decisions, the yearly juggernaut and the Final Boss.

// ===================== PROGRAM STATUS =====================
const PTIERS=[["Doormat","🪵"],["Mid-Major","🏫"],["Rising Program","📈"],["Power Program","💪"],["National Contender","🔥"],["Blue Blood","💎"],["Dynasty","👑"]];
const PCUT=[0,1.7,2.4,3.05,3.6,4.15,4.6];
function progScore(){
  const u=S.user,t=T(u),H=(S.history||[]).filter(h=>h.team===u),last=H.slice(-5),wins=last.length?last.reduce((s,h)=>s+h.w,0)/last.length:record(u).w*1.2;
  const deep=last.filter(h=>/Sweet 16|Elite Eight|Final Four|title game|Champion/i.test(h.result||"")).length,titles=H.slice(-8).filter(h=>h.champ===u).length;
  return t.pres*.72+clamp((wins-12)/18,0,1)*.9+deep*.12+titles*.3;
}
function progTier(){if(!G19())return 0;const sc=progScore(),H=(S.history||[]).filter(h=>h.team===S.user);let k=0;PCUT.forEach((c,i)=>{if(sc>=c)k=i});
  if(k===6&&H.slice(-8).filter(h=>h.champ===S.user).length<2)k=5;return k}
const tierBoost=()=>G19()?progTier()*.012:0;
function statusHTML(){
  if(!G19())return "";const k=progTier(),sc=progScore(),nx=k<6?PCUT[k+1]:null,lo=PCUT[k],pct=nx?Math.round(clamp((sc-lo)/(nx-lo),0,1)*100):100;
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>🏛️ Program status</h3><span class="tag amber">${PTIERS[k][1]} ${PTIERS[k][0]}</span></div>
    <div class="ptiers">${PTIERS.map((x,i)=>`<span class="${i===k?"on":i<k?"past":""}">${x[1]}<small>${x[0]}</small></span>`).join("")}</div>
    ${nx?`<div class="xpbar"><i style="width:${pct}%"></i></div><p class="muted" style="font-size:13px">${pct}% of the way to <b>${PTIERS[k+1][0]}</b>. Prestige, recent wins, deep March runs and titles all count.${k===5?" Dynasty status takes 2 titles in 8 years.":""}</p>`:`<p>You built a dynasty. 👑</p>`}
    <p class="muted" style="font-size:13px">Each status level adds +1.2% to every recruit's commit chance (+${Math.round(tierBoost()*1000)/10}% now).</p></div>`;
}
function statusCheck(before){
  const k=progTier();if(k===before)return;const me=T(S.user),up=k>before;
  news(`${PTIERS[k][1]} PROGRAM STATUS: ${me.name} ${up?"rose":"fell"} to ${PTIERS[k][0]}.`);
  gtoast(PTIERS[k][1],up?"Program status up":"Program status down",`${me.name} · ${PTIERS[k][0]}`,up?"#ffd34d":"#fb7185");
  post({h:"@CBBonCourtside",n:"Courtside Central",v:true,txt:up?`${me.name} is officially a ${PTIERS[k][0].toUpperCase()} now. ${PTIERS[k][1]} Coach ${S.coach.name||me.abbr} built this.`:`${me.name} has slipped to ${PTIERS[k][0]}. The heat is on.`,tag:"Status",likes:clout(up?4:2)});
  if(up)addXP(200*k);
}

// ===================== COMMITMENT CEREMONIES =====================
function cereStart(c){
  const won=c.status==="signed",me=S.user,pool=rankIds().filter(id=>id!==me&&id!==c.rvt).slice(0,12),r1=c.rvt!=null?c.rvt:pool[0],r2=pool.find(id=>id!==r1);
  const hats=[me,r1,r2].sort(()=>Math.random()-.5),winner=won?me:(c.rvt!=null?c.rvt:r1),fake=won?(Math.random()<.35?(r1===me?r2:r1):null):(Math.random()<.3?me:null);
  S.off.cere={n:c.n,st:c.st,pos:c.pos,won,hats,winner,fake,org:originOf(c)};
  try{setTimeout(()=>{try{sfx(won?"huge":"horn")}catch(e){}},fake!=null?3300:1900)}catch(e){}
}
function cereHTML(){
  const C=S.off&&S.off.cere;if(!C)return "";const W=T(C.winner),F=C.fake!=null?T(C.fake):null,d1=F?3.2:1.8;
  return `<div class="cere-ov" role="dialog" aria-label="Commitment ceremony"><div class="cere-box" style="--wc:${W.c1}">
    <span class="eyebrow">Live · Commitment ceremony</span><div class="cere-face">${faceSVG(C.n,null,110,{full:true,origin:C.org})}</div><h2>${"★".repeat(C.st)} ${esc(C.n)}</h2><p class="muted">${esc(POS_NAME[C.pos]||C.pos)} · the gym is packed, the cameras are rolling</p>
    <div class="hats">${C.hats.map(id=>{const t=T(id),cls=id===C.winner?"win":F&&id===C.fake?"fake":"";return `<div class="hat ${cls}" style="--c1:${t.c1};--c2:${t.c2};--d:${d1}s;--fd:1.6s"><span>🧢</span><b>${esc(t.abbr)}</b></div>`}).join("")}</div>
    <div class="cere-lines"><p style="--d:.2s">He reaches under the table…</p>${F?`<p style="--d:1.6s">He grabs the <b>${esc(F.name)}</b> hat… 😳</p><p style="--d:3.2s"><b>…AND TOSSES IT!</b></p>`:""}
    <p class="cere-res ${C.won?"good":"bad"}" style="--d:${d1+.2}s">${C.won?`🎉 He's coming to ${esc(T(S.user).name)}!`:`💔 He picks ${esc(W.name)}.`}</p></div>
    <button class="btn" data-act="cereDone" style="--d:${d1+.6}s">Continue</button></div></div>`;
}

// ===================== DRAFT NIGHT =====================
function draftNightHTML(){
  const O=S.off;if(!O||!G19())return "";const mine=new Set((O.draft||[]).map(d=>d.name)),top=O.topDraft||[];if(!top.length&&!(O.draft||[]).length)return "";
  const extra=(O.draft||[]).filter(d=>d.pick>top.length);
  return `<div class="panel dnight" data-c="blue"><div class="row" style="justify-content:space-between"><h3>🎤 Draft night</h3>${O.draft&&O.draft.length?`<span class="tag good">${O.draft.length} of yours drafted</span>`:""}</div>
    <div class="dn-list">${top.map((d,i)=>`<div class="dn ${mine.has(d.name)?"me":""}" style="--d:${i*.45}s"><span class="num">${d.pick}</span><span class="pface dnf">${faceSVG(d.name,T(d.tid),34,{origin:originByName(d.name)})}</span><div><small>With the ${ordinal(d.pick)} pick…</small><b>${esc(d.name)}</b><em>${d.pos} · ${esc(T(d.tid).name)}</em></div>${mine.has(d.name)?"<i>🎉 YOUR GUY</i>":""}</div>`).join("")}
    ${extra.map((d,i)=>`<div class="dn me" style="--d:${(top.length+i)*.45}s"><span class="num">${d.pick}</span><span class="pface dnf">${faceSVG(d.name,T(S.user),34,{origin:originByName(d.name)})}</span><div><small>Round ${d.round}…</small><b>${esc(d.name)}</b><em>${d.pos} · ${esc(T(S.user).name)}</em></div><i>🎉 YOUR GUY</i></div>`).join("")}</div></div>`;
}
function draftPay(){
  const O=S.off;if(!O||O.dnPaid||!G19())return;O.dnPaid=1;const D=O.draft||[];if(!D.length)return;const me=T(S.user);
  addXP(D.reduce((s,d)=>s+(d.round===1?150:60),0));const f=D.find(d=>d.round===1)||D[0];
  post({h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,mine:true,txt:`So proud of ${f.name}. Pick No. ${f.pick}. From our gym to the league. 🙏 #${me.abbr}Made`,tag:"Draft",likes:clout(3)});
  if(D.filter(d=>d.round===1).length>=2)news(`🎤 ${D.filter(d=>d.round===1).length} first-rounders from ${me.name}. Recruits are watching.`);
}

// ===================== BREAKING NEWS DECISIONS =====================
const DRAMA={
  agent:{t:(X)=>`🚨 Agents are circling ${X.p.n}. They're telling him he's a lottery pick right now.`,o:[["Sit down with him","sit"],["Call his mom","mom"],["Ignore it","ign"]]},
  tamper:{t:(X)=>`🚨 ${X.c} of ${T(X.t).name} accused you of tampering on live TV.`,o:[["Fire back","fire"],["Stay classy","classy"],["Troll him online","troll"]]},
  docu:{t:()=>`🎬 A streaming service wants cameras in your locker room for the rest of the season.`,o:[["Let them film","yes"],["No cameras","no"]]},
  visit:{t:(X)=>`⭐ A five-star from ${X.town} wants an official visit this weekend.`,o:[["Host him yourself","host"],["Send an assistant","asst"],["Pass","pass"]]},
  scare:{t:(X)=>`🩺 ${X.p.n} went down hard in practice. The scans are inconclusive.`,o:[["Rest him 2 games","rest"],["Let him play","play"]]},
  meet:{t:()=>`😤 The locker room is tense after the losses.`,o:[["Players-only meeting","meet"],["Brutal practice","hard"],["Give them a day off","off"]]},
  booster:{t:()=>`💰 A huge booster offers $2M for the practice facility… if his nephew gets minutes.`,o:[["Take the money","take"],["Turn it down","no"]]},
};
function dramaRoll(){
  if(!G19()||S.phase!=="regular"||S.day<3)return;const D=S.drama&&S.drama.season===S.season?S.drama:(S.drama={season:S.season,used:[],cur:null});
  if(D.cur||D.used.length>=3||Math.random()>.1)return;const me=T(S.user),st=me.roster.slice().sort((a,b)=>b.ovr-a.ovr),streak=(()=>{let n=0;const R=(S.results||[]).filter(r=>r.h===S.user||r.a===S.user);for(let i=R.length-1;i>=0;i--){if((R[i].h===S.user)===(R[i].hs>R[i].as))break;n++}return n})();
  const can=Object.keys(DRAMA).filter(k=>!D.used.includes(k)&&(k!=="meet"||streak>=2)&&(k!=="tamper"||rivalCoaches().length)&&(k!=="agent"||st[0].yr<3));if(!can.length)return;
  const k=can[Math.floor(Math.random()*can.length)],X={k};
  if(k==="agent")X.p=st[0];if(k==="scare")X.p=st[1+Math.floor(Math.random()*3)];if(k==="tamper"){const t=rivalCoaches()[0];X.t=t;X.c=`Coach ${coachOf(T(t)).n}`}if(k==="visit")X.town=cp(["your backyard","across the state","the next town over"]);
  D.cur={k,pid:X.p?X.p.id:null,t:X.t,c:X.c,town:X.town,txt:DRAMA[k].t(X)};D.used.push(k);news(D.cur.txt);
}
function dramaCard(){
  const D=S.drama;if(!G19()||!D||D.season!==S.season||!D.cur)return "";const C=D.cur;
  return `<div class="panel drama" data-c="bad"><div class="row" style="justify-content:space-between"><h3>Breaking</h3><span class="tag bad">Your call</span></div><p class="dq">${esc(C.txt)}</p>
    <div class="row">${DRAMA[C.k].o.map(([l,v])=>`<button class="btn ghost" data-act="dramaPick" data-v="${v}">${esc(l)}</button>`).join("")}</div></div>`;
}
function dramaPick(v){
  const D=S.drama,C=D&&D.cur;if(!C)return;D.cur=null;const me=T(S.user),p=C.pid!=null?me.roster.find(x=>x.id===C.pid):null,u=S.user,X=grind();S.mo=S.mo||{};let out="";
  const rel=(q,n)=>{if(q)q.rel=clamp((q.rel??60)+n,0,100)};
  switch(C.k){
    case "agent":if(v==="sit"){rel(p,15);addXP(30);out=`${p.n} says he's locked in for the season.`}else if(v==="mom"){rel(p,8);p.ovr=Math.min(99,p.ovr+1);out=`His mom set him straight. ${p.n} is playing angry (+1 OVR).`}else{rel(p,-12);out=`${p.n} is distracted. Your relationship took a hit.`}break;
    case "tamper":{const t=T(C.t);if(v==="fire"){addBeef(t,20);addXP(50);S.job.sec=clamp(S.job.sec-2,0,100);out=`You fired back. The clip is everywhere. The AD isn't thrilled.`}else if(v==="classy"){S.job.sec=clamp(S.job.sec+2,0,100);out="You took the high road. The AD loves it."}else{addBeef(t,30);prof().followers+=clout(2);post({h:`@Coach${(S.coach.name||me.abbr).replace(/\W/g,"")}`,n:`Coach ${S.coach.name||me.abbr}`,v:true,mine:true,viral:true,txt:`Imagine being this worried about us 😂 See you on the court, ${C.c}.`,tag:"🔥 Viral",likes:clout(10)});out="Your troll went viral. This rivalry just got nasty."}break}
    case "docu":if(v==="yes"){X.bank+=6;me.roster.forEach(q=>rel(q,-4));out="Cameras are rolling. Recruits love it (+6 recruiting points). Some players hate it."}else{me.roster.forEach(q=>rel(q,3));out="No cameras. Your players appreciate it."}break;
    case "visit":if(v==="host"){X.bank+=6;addXP(40);S.mo[u]=(S.mo[u]||0)-.5;out="Huge visit (+6 recruiting points). Practice was a little light this week."}else if(v==="asst"){X.bank+=2;out="Your assistant held it down (+2 recruiting points)."}else out="You passed. Focus on the season.";break;
    case "scare":if(v==="rest"){p.inj=Math.max(p.inj||0,2);rel(p,6);out=`${p.n} sits 2 games. He appreciated the caution.`}else if(Math.random()<.5){addXP(30);out=`${p.n} played through it and looked fine. Tough kid.`}else{p.inj=Math.max(p.inj||0,5);out=`Bad call. ${p.n} aggravated it and is out 5 games.`}break;
    case "meet":if(v==="meet"){S.mo[u]=clamp((S.mo[u]||0)+1.5,-3,3);out="The players-only meeting worked. They're fired up."}else if(v==="hard"){S.mo[u]=clamp((S.mo[u]||0)+1,-3,3);me.roster.forEach(q=>rel(q,-5));out="Brutal practice. They're sharper, and a little mad at you."}else{me.roster.forEach(q=>rel(q,5));out="A day off. The vibes are better."}break;
    case "booster":if(v==="take"){S.job.sec=clamp(S.job.sec+3,0,100);X.bank+=8;me.roster.forEach(q=>rel(q,-4));out="Money's in (+8 recruiting points). The locker room noticed the nephew though."}else{addXP(50);S.job.sec=clamp(S.job.sec-2,0,100);out="You turned it down. Integrity intact. The booster is sulking."}break;
  }
  news(`📰 ${out}`);gtoast("📰","Your call",out.length>70?out.slice(0,68)+"…":out,"#6ed2ff");
}

// ===================== THE JUGGERNAUT AND THE FINAL BOSS =====================
function jugSetup(){return "";
  if(!G19()||(S.jug&&S.jug.season===S.season))return;let pool=S.teams.filter(t=>t.id!==S.user&&CONF_TIER[t.conf]===2);if(!pool.length)pool=S.teams.filter(t=>t.id!==S.user&&CONF_TIER[t.conf]>=2);if(!pool.length)return;
  const t=pool[Math.floor(Math.random()*pool.length)];t.roster.slice().sort((a,b)=>b.ovr-a.ovr).slice(0,5).forEach(p=>{p.ovr=Math.min(90,Math.max(p.ovr+9,82+Math.floor(Math.random()*5)))});
  S.jug={season:S.season,id:t.id,boss:null};RK.key=null;
  news(`🧨 Nobody's talking about ${t.name}. They should be. Their starting five is loaded.`);
  post({h:"@TheBubbleBoy",n:"",v:true,txt:`Mark it down: ${t.name} (${CONFS[t.conf]}) is this year's juggernaut. Nobody wants them in March. 🧨`,tag:"Juggernaut",likes:clout(2)});
}
function jugGame(gm){return "";
  const J=S.jug;if(!G19()||!J||J.season!==S.season||gm.winner!==S.user)return;const o=gm.h===S.user?gm.a:gm.h;
  if(o===J.id&&!J.beatJ){J.beatJ=1;addXP(150);gtoast("🧨","Juggernaut slayer",`You took down ${T(o).name}`,"#ff8a3c");news(`🧨 You slayed the juggernaut: ${T(o).name}. (+150 XP)`)}
  if(false){addXP(200);gtoast("👹","Final Boss defeated",`You beat ${T(o).name}`,"#ffd34d");news(`👹 You beat the Final Boss, ${T(o).name}. (+200 XP)`)}
}
function bossBanner(){return "";
  const J=S.jug,ug=G19()&&S.phase!=="offseason"?userGame():null;if(!J||J.season!==S.season||!ug)return "";const o=ug.h===S.user?ug.a:ug.h;
  if(false)return `<div class="bossb boss">👹 <b>FINAL BOSS:</b> ${esc(T(o).name)} is next. Win for +200 XP.</div>`;
  if(o===J.id&&!J.beatJ)return `<div class="bossb jug">🧨 <b>JUGGERNAUT:</b> ${esc(T(o).name)} is next. Win for +150 XP.</div>`;return "";
}
function jugTile(){return "";const J=S.jug;if(!G19()||!J||J.season!==S.season)return "";const a=T(J.id),b=J.boss!=null?T(J.boss):null;
  return `<div class="jugrow"><button class="jt" data-act="tab" data-t="standings"><small>🧨 Juggernaut</small><b>${esc(a.name)}</b><span>${recStr(a.id)}${rankOf(a.id)<=25?` · No. ${rankOf(a.id)}`:""}${J.beatJ?" · ✅ slain":""}</span></button>${false?`<button class="jt boss" data-act="tab" data-t="top25"><small>👹 Final Boss</small><b>${esc(b.name)}</b><span>${recStr(b.id)}${rankOf(b.id)<=25?` · No. ${rankOf(b.id)}`:""}${J.beatB?" · ✅ beaten":""}</span></button>`:""}</div>`}

function patch20(){
  const of0=offer;offer=function(si,ci){const c=S.off&&S.off.board[si]&&S.off.board[si].cands[ci],was=c&&c.status;of0(si,ci);try{if(c&&was==="open"&&c.status!=="open"&&c.st>=4&&G19())cereStart(c)}catch(e){}};
  // Insert into the page that was just drawn instead of rebuilding it.
  const addAt=(sel,pos,html)=>{if(!html)return;const el=app.querySelector&&app.querySelector(sel);if(el&&el.insertAdjacentHTML)el.insertAdjacentHTML(pos,html);else if(!app.querySelector)app.innerHTML+=html};
  const ro0=renderOff;renderOff=function(){ro0();try{if(S.off&&S.off.step==="recap")addAt(".grid2","beforebegin",draftNightHTML());if(S.off&&S.off.cere){if(app.insertAdjacentHTML)app.insertAdjacentHTML("beforeend",cereHTML());else app.innerHTML+=cereHTML()}}catch(e){}};
  const bo1=beginOffseason;beginOffseason=function(){const before=G19()?progTier():0;bo1();try{if(G19()){statusCheck(before);draftPay()}}catch(e){}};
  const ss1=startSeason;startSeason=function(y){ss1(y);try{jugSetup()}catch(e){}};
  const pr1=playRound;playRound=function(r){const x=pr1(r);try{dramaRoll()}catch(e){}return x};
  const gA1=gameAch;gameAch=function(gm){gA1(gm);try{jugGame(gm)}catch(e){}};
  const nc0=nextCard;nextCard=function(){try{jugSetup()}catch(e){}return dramaCard()+bossBanner()+nc0()};
  const d1=dashHTML;dashHTML=function(){return d1()+jugTile()};
  const th0=tabHistory;tabHistory=function(){return statusHTML()+th0()};
  const rh0=renderHub;renderHub=function(){rh0();try{if(G19()){const k=progTier();addAt(".tb-sub","afterbegin",`<span class="pstat">${PTIERS[k][1]} ${PTIERS[k][0]}</span> `)}}catch(e){}};
  const bt1=badgeTokens;badgeTokens=function(){const B=bt1();try{if(S.drama&&S.drama.cur&&S.drama.season===S.season)B.home="dr-"+S.drama.used.length}catch(e){}return B};
  Object.assign(ACT,{cereDone(){if(S.off)S.off.cere=null},dramaPick(d){dramaPick(d.v)}});
}
