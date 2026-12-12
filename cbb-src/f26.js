// ===================== GAME SIM: minutes plan, closing five, halftime adjustments, injuries =====================
// Sim-only coaching. Everything is skipped in Head to Head so those games stay identical.

// ---------- Minutes plan & closing five ----------
function mins(){if(!S.mins||S.mins.team!==S.user)S.mins={team:S.user,t:{},close:[]};return S.mins}
function defaultMin(p){const {st,bench}=rotation(T(S.user));if(st.includes(p))return 30;const i=bench.indexOf(p);return i<0?0:i<3?14:i<5?6:0}
const tgtMin=p=>{const M=mins();return M.t[p.id]!=null?M.t[p.id]:defaultMin(p)};
// Called by the engine whenever it picks a new five for a team. Returns a five, or null to keep the default.
function lineupHook(g,id,out,fresh){
  if(id!==S.user||!G25()||!S.mins||S.mins.team!==S.user)return null;const M=S.mins,t=T(id);
  const ok=p=>!p.inj&&!p.rsNow&&(g.pf[p.id]||0)<5,cand=t.roster.filter(ok);if(cand.length<5)return null;
  const closing=(g.half>=2&&g.clock<=240)||g.half>2;
  M.close=M.close.filter(i=>t.roster.some(p=>p.id===i));
  if(closing&&M.close.length){const five=M.close.map(i=>PL[i]).filter(p=>p&&ok(p)&&t.roster.includes(p));for(const p of out)if(five.length<5&&!five.includes(p)&&ok(p))five.push(p);for(const p of cand)if(five.length<5&&!five.includes(p))five.push(p);return five.slice(0,5)}
  if(!Object.keys(M.t).length||(fresh&&g.el<5))return null;
  creditMin(g,id);const frac=Math.min(1,g.el/2400);
  return cand.map(p=>[p,tgtMin(p)*60*frac-((g.box[p.id]&&g.box[p.id].min)||0)+(out.includes(p)?30:0)]).sort((a,b)=>b[1]-a[1]).slice(0,5).map(x=>x[0]);
}
// Players who expect real minutes and don't get them get unhappy.
function minuteMood(){
  if(!G25())return;const me=T(S.user),gp=gamesPlayed(S.user);if(gp<6)return;const byOvr=me.roster.filter(p=>!p.rsNow).sort((a,b)=>b.ovr-a.ovr);
  for(const p of me.roster){if(p.rsNow||p.inj||!p.s.g)continue;const r=byOvr.indexOf(p),exp=p.promise&&p.promise.k&&p.promise.k.startsWith("min")?+p.promise.k.slice(3):r<5?24:r<8?12:0,mpg=p.s.min/60/p.s.g;
    if(exp-mpg>=8){p.rel=clamp((p.rel??60)-2,0,100);if(!p.minGripe){p.minGripe=S.season;news(`😠 ${p.n} is frustrated with his minutes (${f1(mpg)} a game). Unhappy players may transfer.`)}}
    else if(p.minGripe===S.season&&exp-mpg<4){p.minGripe=0}}
}
function minutesHTML(){
  if(!G25())return "";const me=T(S.user),M=mins(),list=me.roster.filter(p=>!p.rsNow).sort((a,b)=>tgtMin(b)-tgtMin(a)||b.ovr-a.ovr),sum=list.reduce((s,p)=>s+tgtMin(p),0);
  return `<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>⏱️ Minutes plan & closing five</h3><button class="small-btn" data-act="minReset">Reset to auto</button></div>
    <p class="muted" style="font-size:13px">Set target minutes for each player (a game has 200 player-minutes). The sim works toward these targets. Pick up to five closers: they play the last 4 minutes of every game and overtime. Talented players who get far fewer minutes than they expect get unhappy.</p>
    <p><b class="num">${sum}</b> of 200 minutes planned${Math.abs(sum-200)>20?' <span class="tag bad">Way off 200</span>':""} · Closers: <b>${M.close.length}/5</b></p>
    <div class="mn-list">${list.map(p=>{const set=M.t[p.id]!=null,cl=M.close.includes(p.id),mpg=p.s.g?f1(p.s.min/60/p.s.g):"–";return `<div class="mn-r"><span class="mn-n">${plink(p.id,p.n)}<span class="sub">${p.pos} · ${p.ovr} · ${mpg} mpg${p.minGripe===S.season?' · <span style="color:var(--bad)">unhappy</span>':""}</span></span>
      <span class="mn-c"><button class="small-btn" data-act="minAdj" data-id="${p.id}" data-v="-2" aria-label="Fewer minutes">−</button><b class="num ${set?"":"auto"}">${tgtMin(p)}</b><button class="small-btn" data-act="minAdj" data-id="${p.id}" data-v="2" aria-label="More minutes">+</button>
      <button class="uchip ${cl?"on":""}" data-act="minClose" data-id="${p.id}">Closer</button></span></div>`}).join("")}</div></div>`;
}

// ---------- Halftime adjustments ----------
const FOCUS={none:"No change",paint:"Attack the paint",threes:"Shoot more threes",slow:"Slow the pace",fast:"Push the pace"};
function adjMk(g,o,d,sh){const A=g.adj&&g.adj[d];if(!A||!A.stop||sh.id!==A.star)return 0;const st=(g.lu[d]||[]).find(p=>p.id===A.stop);return st?-(.02+(g.A[st.id].pdef-72)*.0015):0}
function adjType(g,o,type,R){const A=g.adj&&g.adj[o];if(!A||!A.focus)return type;if(A.focus==="paint"&&type==="three"&&R()<.35)return "rim";if(A.focus==="paint"&&type==="mid"&&R()<.3)return "rim";if(A.focus==="threes"&&type!=="three"&&R()<.28)return "three";return type}
const adjPace=(g,o)=>{const A=g.adj&&g.adj[o];return A?A.focus==="slow"?1.18:A.focus==="fast"?.84:1:1};
function adjHTML(W){
  const g=W.g,u=S.user;if(W.kind!=="user"||!G25()||g.half!==2)return "";const o=opp(g,u),A=W.adj||(W.adj={d:g.pl[u].d,focus:"none",stop:null});
  const star=leaderOf(g,o),mine=(T(u).roster||[]).filter(p=>!p.inj&&!p.rsNow).sort((a,b)=>attrVal(b,"pdef")-attrVal(a,"pdef")).slice(0,6);
  const ts=id=>g.tstat[id],pct=(m,n)=>n?Math.round(m/n*100)+"%":"–";
  return `<div class="ht-adj"><b>Halftime adjustments</b>
    <p class="sub">First half: you're shooting ${pct(ts(u).fgm,ts(u).fga)} (${ts(u).tpm}-${ts(u).tpa} from three) with ${ts(u).to} turnovers. They're at ${pct(ts(o).fgm,ts(o).fga)}.${star?` ${esc(star.n)} leads them with ${boxOf(g,star).pts}.`:""}</p>
    <span class="sub">Defense</span><div class="dp-b">${Object.entries(DSCH).map(([k,v])=>`<button class="uchip ${A.d===k?"on":""}" data-act="adjSet" data-k="d" data-v="${k}">${esc(v.name)}</button>`).join("")}</div>
    ${star?`<span class="sub">Who guards ${esc(star.n)}?</span><div class="dp-b"><button class="uchip ${!A.stop?"on":""}" data-act="adjSet" data-k="stop" data-v="">Normal matchups</button>${mine.map(p=>`<button class="uchip ${A.stop===p.id?"on":""}" data-act="adjSet" data-k="stop" data-v="${p.id}">${esc(p.n.split(" ").pop())} (${attrVal(p,"pdef")} D)</button>`).join("")}</div>`:""}
    <span class="sub">Second-half focus</span><div class="dp-b">${Object.entries(FOCUS).map(([k,v])=>`<button class="uchip ${A.focus===k?"on":""}" data-act="adjSet" data-k="focus" data-v="${k}">${v}</button>`).join("")}</div></div>`;
}
function adjApply(W){
  const g=W.g,u=S.user,A=W.adj;if(!A||W.kind!=="user")return;const o=opp(g,u),star=leaderOf(g,o);
  if(A.d&&A.d!==g.pl[u].d){g.pl[u]={...g.pl[u],d:A.d};g.mix={}}
  g.adj=g.adj||{};g.adj[u]={focus:A.focus==="none"?null:A.focus,stop:A.stop||null,star:star?star.id:null};
  const bits=[A.d!==plan(u).d?DSCH[A.d].name:null,A.focus!=="none"?FOCUS[A.focus].toLowerCase():null,A.stop&&PL[A.stop]&&star?`${PL[A.stop].n} on ${star.n}`:null].filter(Boolean);
  if(bits.length)say(g,`Halftime adjustments for ${T(u).abbr}: ${bits.join(", ")}.`,true);
}
const htSimOn=()=>S&&S.htSim===true;

// ---------- Injuries ----------
const INJ=[["Sprained ankle",1,3,30],["Bruised knee",1,2,14],["Illness",1,1,10],["Concussion",2,5,10],["Hamstring strain",2,6,12],["High ankle sprain",4,8,8],["Broken hand",6,10,5],["Stress fracture in foot",8,14,4],["Torn meniscus",6,12,3],["Torn ACL",0,0,2.5],["Torn Achilles",0,0,1]];
function gamesLeft(){return Math.max(1,DAYS-S.day)+12}
function injAssign(p,tid){
  let tot=INJ.reduce((s,x)=>s+x[3],0)*Math.random(),I=INJ[0];for(const x of INJ){tot-=x[3];if(tot<=0){I=x;break}}
  const season=I[1]===0,mine=tid===S.user;let n=season?gamesLeft():I[1]+Math.floor(Math.random()*(I[2]-I[1]+1));
  if(!season&&mine)n=Math.max(1,Math.round(n*(1-.12*fac("med"))));
  p.inj=n;p.injT={n:I[0],season,s:S.season};return I[0];
}
function injAfter(g,before){
  if(!G25())return;
  for(const id of [g.home,g.away])for(const p of T(id).roster){if(!p.inj||before.has(p.id)||(p.injT&&p.injT.s===S.season&&p.injT.g===S.day))continue;
    const name=injAssign(p,id);p.injT.g=S.day;
    const txt=p.injT.season?`${p.pos} ${p.n}: ${name.toLowerCase()}. He's out for the season.`:`${p.pos} ${p.n}: ${name.toLowerCase()}, out about ${p.inj} game${p.inj>1?"s":""}.`;
    if(id===S.user){const i=S.news.findIndex(x=>x.startsWith(`Injury: ${p.pos} ${p.n}`));if(i>=0)S.news[i]=`Injury: ${txt}`;else news(`Injury: ${txt}`)}
    else if(p.ovr>=84&&p.injT.season)wire("Injury",`${T(id).abbr}'s ${txt}`,p.id);
  }
  // Rushed-back players: re-injury risk while they play through it.
  for(const id of [g.home,g.away])for(const p of T(id).roster)if(p.rush&&g.box[p.id]&&g.box[p.id].min>0){
    if(Math.random()<.1){p.inj=Math.ceil(p.rush.left*1.5)+1;p.injT={n:`Re-aggravated ${p.rush.n.toLowerCase()}`,season:false,s:S.season,g:S.day};if(id===S.user)news(`🚑 ${p.n} re-aggravated his ${p.rush.n.toLowerCase()} after rushing back. Out ${p.inj} games.`);p.rush=null}
  }
}
function rushTick(){if(!G25())return;for(const t of S.teams)for(const p of t.roster){if(p.rush){p.rush.left--;if(p.rush.left<=0)p.rush=null}if(!p.inj&&p.injT&&!p.injT.season)p.injT=null}}
function injuriesHTML(){
  if(!G25())return "";const me=T(S.user),L=me.roster.filter(p=>p.inj||p.rush);if(!L.length)return "";
  return `<div class="panel" data-c="bad"><h3>🚑 Injury report</h3>${L.map(p=>`<div class="dp-r"><span>${plink(p.id,p.n)} <span class="sub">${p.injT?esc(p.injT.n):"Injured"}${p.rush?" · playing through it (weaker, can re-injure)":p.injT&&p.injT.season?" · out for the season":` · out ${p.inj} game${p.inj>1?"s":""}`}</span></span>
    <span class="dp-b">${p.inj&&!(p.injT&&p.injT.season)&&p.inj>=2?`<button class="small-btn" data-act="rushBack" data-id="${p.id}">Rush back</button>`:""}${canMedRS(p)?`<button class="small-btn" data-act="medRS" data-id="${p.id}">Medical redshirt</button>`:p.medRS?'<span class="tag amber">Medical redshirt</span>':""}</span></div>`).join("")}
    <p class="muted" style="font-size:12.5px">Rushing a player back puts him on the floor now, but he plays below his normal level and has a real chance of re-injury until he would have healed.</p></div>`;
}

function patch26(){
  const pr3=playRound;playRound=function(r){const x=pr3(r);try{minuteMood();rushTick()}catch(e){}return x};
  const fg0=finalizeGame;finalizeGame=function(g){const before=new Set();for(const id of [g.home,g.away])for(const p of T(id).roster)if(p.inj)before.add(p.id);const r=fg0(g);try{injAfter(g,before)}catch(e){}return r};
  const ng0=newGame;newGame=function(gm,txt){const g=ng0(gm,txt);try{if(G25())for(const id of [g.home,g.away])for(const p of T(id).roster)if(p.rush&&g.A[p.id])for(const k in g.A[p.id])g.A[p.id][k]*=.92}catch(e){}return g};
  const bo3=beginOffseason;beginOffseason=function(){bo3();try{if(G25())for(const t of S.teams)for(const p of t.roster){if(p.injT&&p.injT.season&&(p.injT.n.includes("ACL")||p.injT.n.includes("Achilles")))p.ovr=Math.max(40,p.ovr-2);p.injT=null;p.rush=null;p.inj=0;p.minGripe=0}}catch(e){}};
  const tp0=tabPlan;tabPlan=function(){return minutesHTML()+tp0()};
  const tr1=tabRoster;tabRoster=function(){return injuriesHTML()+tr1()};
  const hh0=halftimeHTML;halftimeHTML=function(W){const h=hh0(W);if(!h)return h;const a=adjHTML(W);if(!a)return h;const k='<div class="row"><button class="btn" data-act="wHT">';
    return h.replace(k,a+`<div class="row"><button class="btn ghost" data-act="wHTsim">Sim the second half</button><button class="btn" data-act="wHT">`)};
  const sim0=ACT.sim,sr0=ACT.simRound;
  Object.assign(ACT,{
    sim(){const gm=userGame();if(gm&&htSimOn()&&G25()&&S.phase!=="h2h"){ACT.watch();const W=WATCH;if(W){W.pp=null;W.paused=false;W.fromSim=true;let n=0;while(!W.g.over&&!(W.ht&&!W.ht.done)&&n++<4000)wStep(1);if(!W.g.over)return}}sim0()},
    simRound(){const gm=userGame();if(gm&&htSimOn()&&G25()&&(S.phase==="ctourn"||S.phase==="ncaa")){ACT.watch();const W=WATCH;if(W){W.pp=null;W.paused=false;W.fromSim=true;let n=0;while(!W.g.over&&!(W.ht&&!W.ht.done)&&n++<4000)wStep(1);if(!W.g.over)return}}sr0()},
    wHT(){const W=WATCH;if(!W||!W.ht)return;adjApply(W);W.ht.done=1;W.paused=false},
    wHTsim(){const W=WATCH;if(!W||!W.ht)return;adjApply(W);W.ht.done=1;W.paused=false;let n=0;while(!W.g.over&&n++<4000)wStep(1)},
    adjSet(d){const W=WATCH;if(!W||!W.adj)return;if(d.k==="stop")W.adj.stop=d.v?+d.v:null;else W.adj[d.k]=d.v},
    minAdj(d){const M=mins(),p=PL[+d.id];if(!p)return;M.t[p.id]=clamp(tgtMin(p)+(+d.v),0,40)},
    minReset(){const M=mins();M.t={};M.close=[]},
    minClose(d){const M=mins(),id=+d.id,i=M.close.indexOf(id);if(i>=0)M.close.splice(i,1);else if(M.close.length<5)M.close.push(id)},
    rushBack(d){const p=PL[+d.id];if(!p||!p.inj||(p.injT&&p.injT.season))return;p.rush={left:p.inj,n:p.injT?p.injT.n:"injury"};p.inj=0;news(`⚠️ ${p.n} is rushing back from his ${(p.injT?p.injT.n:"injury").toLowerCase()}.`)},
    htSimT(){S.htSim=!htSimOn()},
  });
}
