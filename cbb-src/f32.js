// ===================== STATS & RANKINGS =====================
// Coaches Poll, tempo-free efficiency ratings, Four Factors, schedule win odds, all-time records vs opponents,
// streaks, conference clinch scenarios and double-double / triple-double tracking.

// ---------- Team totals for every game ----------
function ttS(){if(!S.tt||S.tt.season!==S.season)S.tt={season:S.season,t:{}};return S.tt}
const TT0=()=>({g:0,pts:0,fga:0,fgm:0,tpa:0,tpm:0,fta:0,ftm:0,orb:0,drb:0,to:0,ast:0,poss:0,o:{pts:0,fga:0,fgm:0,tpa:0,tpm:0,fta:0,ftm:0,orb:0,drb:0,to:0}});
function sideTot(g,tid){const ids=new Set(T(tid).roster.map(p=>p.id)),o={pts:0,fga:0,fgm:0,tpa:0,tpm:0,fta:0,ftm:0,orb:0,drb:0,to:0,ast:0};
  for(const pid in g.box)if(ids.has(+pid)){const b=g.box[pid];for(const k in o)o[k]+=Math.round(b[k]||0)}o.pts=g.score[tid]??o.pts;return o}
const possOf=s=>Math.max(1,s.fga-s.orb+s.to+.44*s.fta);
function ttAdd(g){
  if(!G25())return;const tt=ttS();const A=sideTot(g,g.home),B=sideTot(g,g.away),poss=(possOf(A)+possOf(B))/2;
  for(const [id,me,op] of [[g.home,A,B],[g.away,B,A]]){const r=tt.t[id]||(tt.t[id]=TT0());r.g++;r.poss+=poss;for(const k in me)r[k]+=me[k];for(const k in r.o)r.o[k]+=op[k]||0}
}
const ff=s=>({efg:s.fga?(s.fgm+.5*s.tpm)/s.fga*100:0,tov:s.to/possOf(s)*100,orb:0,ftr:s.fga?s.fta/s.fga*100:0});
function fourFactors(r){const off=ff(r),def=ff(r.o);off.orb=r.orb+r.o.drb?r.orb/(r.orb+r.o.drb)*100:0;def.orb=r.o.orb+r.drb?r.o.orb/(r.o.orb+r.drb)*100:0;return {off,def}}
let EFF={k:null};
function effRatings(){
  const tt=ttS(),k=S.season+"|"+S.results.length+"|"+Object.keys(tt.t).length;if(EFF.k===k)return EFF;
  const ids=Object.keys(tt.t).map(Number).filter(id=>tt.t[id].g>=1),raw={};let lo=0,ld=0,lt=0;
  for(const id of ids){const r=tt.t[id];raw[id]={o:r.pts/r.poss*100,d:r.o.pts/r.poss*100,t:r.poss/r.g};lo+=raw[id].o;ld+=raw[id].d;lt+=raw[id].t}
  const n=Math.max(1,ids.length);lo/=n;ld/=n;lt/=n;const opp={};for(const id of ids)opp[id]=[];
  for(const g of S.results){if(raw[g.h]&&raw[g.a]){opp[g.h].push(g.a);opp[g.a].push(g.h)}}
  let adj={};for(const id of ids)adj[id]={o:raw[id].o,d:raw[id].d};
  for(let it=0;it<6;it++){const nx={};for(const id of ids){const os=opp[id];if(!os.length){nx[id]=adj[id];continue}
    const od=os.reduce((s,x)=>s+adj[x].d,0)/os.length,oo=os.reduce((s,x)=>s+adj[x].o,0)/os.length;nx[id]={o:raw[id].o+(ld-od),d:raw[id].d+(lo-oo)}}adj=nx}
  const rows=ids.map(id=>({id,o:adj[id].o,d:adj[id].d,em:adj[id].o-adj[id].d,t:raw[id].t,g:tt.t[id].g}));
  const rk=(key,desc)=>{const m={};rows.slice().sort((a,b)=>desc?b[key]-a[key]:a[key]-b[key]).forEach((r,i)=>m[r.id]=i+1);return m};
  EFF={k,rows:rows.sort((a,b)=>b.em-a.em),rO:rk("o",1),rD:rk("d",0),rT:rk("t",1),rE:rk("em",1),lo,ld,lt};return EFF;
}

// ---------- Coaches Poll ----------
function voteCoaches(){
  const RD=rankData(),prev=S.cpoll&&S.cpoll.season===S.season?S.cpoll.rank:{},base={};
  RD.order.forEach(i=>{const rc=record(i),n=rc.w+rc.l,pr=prev[i];base[i]=RD.ap[i]+(n?(rc.w/n-.5)*6:0)+[1,0,-1.2,-3][CONF_TIER[T(i).conf]]+(pr&&pr<=25?(26-pr)*.3:0)});
  const pool=RD.order.slice().sort((a,b)=>base[b]-base[a]).slice(0,40),pts={},fpv={};
  for(let v=0;v<32;v++)pool.map(i=>[i,base[i]+normal()*1.5]).sort((a,b)=>b[1]-a[1]).slice(0,25).forEach(([i],k)=>{pts[i]=(pts[i]||0)+25-k;if(!k)fpv[i]=(fpv[i]||0)+1});
  const order=Object.keys(pts).map(Number).sort((a,b)=>pts[b]-pts[a]||base[b]-base[a]),rank={};order.forEach((id,k)=>rank[id]=k+1);
  S.cpoll={season:S.season,order,pts,fpv,rank,prev};
}
const cpRank=id=>S.cpoll&&S.cpoll.season===S.season?S.cpoll.rank[id]||99:99;

// ---------- All-time record vs opponents ----------
function vsAdd(gm){if(!G25()||(gm.h!==S.user&&gm.a!==S.user)||gm.winner==null)return;const o=gm.h===S.user?gm.a:gm.h;S.vs=S.vs||{};const r=S.vs[o]||(S.vs[o]={w:0,l:0});gm.winner===S.user?r.w++:r.l++;r.last=S.season;
  const me=gm.h===S.user?gm.hs:gm.as,th=gm.h===S.user?gm.as:gm.hs;r.lastS=`${gm.winner===S.user?"W":"L"} ${me}-${th}`}
const vsLine=o=>{const r=S.vs&&S.vs[o];return r?`${r.w}-${r.l}`:"0-0"};

// ---------- Streaks ----------
function streaks(){
  const u=S.user,G=S.results.filter(g=>g.h===u||g.a===u),won=g=>(g.h===u?g.hs>g.as:g.as>g.hs);let cur=0,best=0,run=0;
  for(const g of G){if(won(g)){run++;best=Math.max(best,run)}else run=0}
  for(let i=G.length-1;i>=0;i--){const w=won(G[i]);if(i===G.length-1)cur=w?1:-1;else if(w===(cur>0))cur+=w?1:-1;else break}
  const K=S.stk||{home:0,homeBest:0,best:0};return {cur,best,home:K.home,homeBest:K.homeBest,allBest:Math.max(K.best,best)};
}
function stkAdd(gm){if(!G25()||(gm.h!==S.user&&gm.a!==S.user))return;const K=S.stk||(S.stk={home:0,homeBest:0,best:0});
  if(gm.h===S.user&&!gm.neutral){if(gm.winner===S.user){K.home++;K.homeBest=Math.max(K.homeBest,K.home);if(K.home%10===0)news(`🏟️ ${K.home} straight home wins.`)}else{if(K.home>=10)news(`🏟️ The ${K.home}-game home winning streak is over.`);K.home=0}}
  const s=streaks();K.best=Math.max(K.best,s.best)}
const stkStr=n=>n>0?`W${n}`:n<0?`L${-n}`:"–";

// ---------- Clinch scenarios ----------
function confRemaining(id){let n=0;if(S.phase!=="regular")return 0;for(let d=S.day;d<DAYS;d++){const p=S.schedule[d].find(p=>p[0]===id||p[1]===id);if(p&&T(p[0]).conf===T(p[1]).conf)n++}return n}
function clinch(){
  if(!G25()||S.phase!=="regular"||S.day<NC_DAYS)return null;const u=S.user,c=T(u).conf,ts=S.teams.filter(t=>t.conf===c).map(t=>t.id);if(ts.length<3)return null;
  const R={};for(const id of ts){const r=confRec(id);R[id]={w:r.w,l:r.l,rem:confRemaining(id)}}const me=R[u];if(me.rem>8)return null;
  const others=ts.filter(id=>id!==u),maxO=Math.max(...others.map(id=>R[id].w+R[id].rem)),lead=Math.max(...ts.map(id=>R[id].w));
  if(me.w>maxO)return {k:"won",txt:`Clinched the outright ${CONFS[c]} regular-season title.`};
  if(me.w>=maxO)return {k:"share",txt:`Clinched at least a share of the ${CONFS[c]} title. One more win or one loss by the closest chaser makes it outright.`};
  if(me.w+me.rem<lead)return {k:"out",txt:`Mathematically out of the ${CONFS[c]} regular-season title race.`};
  const mags=others.map(id=>({id,m:R[id].w+R[id].rem-me.w+1})).filter(x=>x.m>0).sort((a,b)=>b.m-a.m),top=mags[0];
  if(top.m<=me.rem)return {k:"magic",txt:`Magic number for the outright ${CONFS[c]} title: <b>${top.m}</b> (any mix of your wins and ${esc(T(top.id).name)} losses).`};
  const ahead=others.filter(id=>R[id].w>me.w).sort((a,b)=>R[b].w-R[a].w);return {k:"chase",txt:ahead.length?`${me.rem} league games left, ${R[ahead[0]].w-me.w} game${R[ahead[0]].w-me.w>1?"s":""} behind ${esc(T(ahead[0]).name)}. You need help.`:`${me.rem} league games left and tied for the lead. Win out and it's yours.`};
}

// ---------- Double-doubles & triple-doubles ----------
function ddAdd(g){
  if(!G25())return;
  for(const pid in g.box){const b=g.box[pid],p=PL[pid];if(!p||!b.min)continue;const cats=[b.pts,(b.orb||0)+(b.drb||0),b.ast,b.stl,b.blk].filter(v=>v>=10).length;if(cats<2)continue;
    const D=p.ddx&&p.ddx.s===S.season?p.ddx:(p.ddx={s:S.season,dd:0,td:0,cdd:(p.ddx?p.ddx.cdd:0),ctd:(p.ddx?p.ddx.ctd:0)});D.dd++;D.cdd++;
    if(cats>=3){D.td++;D.ctd++;const t=T(g.home).roster.includes(p)?g.home:g.away,o=t===g.home?g.away:g.home,line=`${b.pts} pts, ${(b.orb||0)+(b.drb||0)} reb, ${b.ast} ast${b.stl>=10?`, ${b.stl} stl`:""}${b.blk>=10?`, ${b.blk} blk`:""}`;
      if(t===S.user){news(`🔺 TRIPLE-DOUBLE: ${p.n} had ${line} vs ${T(o).abbr}.`);gtoast("🔺","Triple-double",`${p.n}: ${line}`,"#ffd34d")}else wire("Triple-double",`${p.n} (${T(t).abbr}): ${line} vs ${T(o).abbr}.`,p.id)}}
}
const ddOf=p=>p.ddx&&p.ddx.s===S.season?p.ddx:{dd:0,td:0,cdd:p.ddx?p.ddx.cdd:0,ctd:p.ddx?p.ddx.ctd:0};

// ---------- Views ----------
const POLL_TABS=[["ap","AP Poll"],["coaches","Coaches Poll"],["eff","Efficiency"],["ballot","Your ballot"],["net","NET"],["sos","Schedule strength"],["recruit","Recruiting"],["bracket","Bracketology"]];
const pollToggle=w=>`<div class="aggr">${POLL_TABS.map(([k,l])=>`<button class="tab ${w===k?"on":""}" data-act="poll" data-p="${k}">${l}</button>`).join("")}</div>`;
function coachesHTML(){
  if(!S.cpoll||S.cpoll.season!==S.season)voteCoaches();const C=S.cpoll;
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>USA TODAY Coaches Poll</h3>${pollToggle("coaches")}</div><div class="tw"><table class="tbl"><thead><tr><th class="n">#</th><th>Team</th><th class="n">Record</th><th class="n hm">Points</th><th class="n">AP</th></tr></thead><tbody>
    ${C.order.slice(0,25).map((id,i)=>{const pr=C.prev[id],d=pr&&pr<=25?pr-(i+1):null;return `<tr class="${id===S.user?"me":""}"><td class="n">${i+1}</td><td><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(T(id))}${esc(T(id).name)}${C.fpv[id]?` <span class="sub">(${C.fpv[id]})</span>`:""}${d?` <span class="mv ${d>0?"up":"dn"}">${d>0?"▲":"▼"}${Math.abs(d)}</span>`:""}</span></td><td class="n">${recStr(id)}</td><td class="n hm">${C.pts[id]||0}</td><td class="n">${rankOf(id)<=25?rankOf(id):"NR"}</td></tr>`}).join("")}</tbody></table></div>
    <p class="muted" style="font-size:13px">32 head coaches vote. Coaches lean harder on records and big-conference résumés than the media, and they move teams more slowly.${cpRank(S.user)>25?` ${esc(T(S.user).name)} are receiving votes outside the top 25.`:""}</p></div>`;
}
function effHTML(){
  const E=effRatings();if(!E.rows.length)return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>Efficiency ratings</h3>${pollToggle("eff")}</div><p class="muted">Ratings appear after the first games are played.</p></div>`;
  const u=E.rows.find(r=>r.id===S.user),top=E.rows.slice(0,25),show=u&&!top.includes(u)?[...top,u]:top;
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>Efficiency ratings</h3>${pollToggle("eff")}</div><div class="tw"><table class="tbl"><thead><tr><th class="n">#</th><th>Team</th><th class="n">AdjEM</th><th class="n">AdjO</th><th class="n">AdjD</th><th class="n hm">Tempo</th></tr></thead><tbody>
    ${show.map(r=>`<tr class="${r.id===S.user?"me":""}"><td class="n">${E.rE[r.id]}</td><td><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(T(r.id))}${esc(T(r.id).name)} <span class="sub">${recStr(r.id)}</span></span></td><td class="n"><b>${r.em>=0?"+":""}${r.em.toFixed(1)}</b></td><td class="n">${r.o.toFixed(1)} <span class="sub">${E.rO[r.id]}</span></td><td class="n">${r.d.toFixed(1)} <span class="sub">${E.rD[r.id]}</span></td><td class="n hm">${r.t.toFixed(1)} <span class="sub">${E.rT[r.id]}</span></td></tr>`).join("")}</tbody></table></div>
    <p class="muted" style="font-size:13px">Points scored and allowed per 100 possessions, adjusted for opponent strength. Tempo is possessions per 40 minutes. National average: ${E.lo.toFixed(1)} points per 100, ${E.lt.toFixed(1)} possessions.</p></div>`;
}
function ffRow(l,a,b,good,suf="%"){return `<tr><th>${l}</th><td class="n ${good(a,b)?"up31":""}">${a.toFixed(1)}${suf}</td><td class="n">${b.toFixed(1)}${suf}</td></tr>`}
function ffHTML(){
  const r=ttS().t[S.user];if(!r||!r.g)return "";const F=fourFactors(r),A=Object.values(ttS().t).filter(x=>x.g),avg=k=>A.reduce((s,x)=>s+fourFactors(x).off[k],0)/A.length;
  const hi=(a,b)=>a>b,lo=(a,b)=>a<b;
  return `<div class="panel" data-c="blue"><h3>📐 Four Factors · ${esc(T(S.user).abbr)}</h3><div class="tw"><table class="tbl ff4"><thead><tr><th></th><th class="n">Offense</th><th class="n">Nat'l avg</th></tr></thead><tbody>
    ${ffRow("Effective FG%",F.off.efg,avg("efg"),hi)}${ffRow("Turnover %",F.off.tov,avg("tov"),lo)}${ffRow("Off. rebound %",F.off.orb,avg("orb"),hi)}${ffRow("FT rate",F.off.ftr,avg("ftr"),hi,"")}</tbody></table>
    <table class="tbl ff4"><thead><tr><th></th><th class="n">Defense</th><th class="n">Nat'l avg</th></tr></thead><tbody>
    ${ffRow("Opp. eFG%",F.def.efg,avg("efg"),lo)}${ffRow("Forced TO %",F.def.tov,avg("tov"),hi)}${ffRow("Opp. OR%",F.def.orb,avg("orb"),lo)}${ffRow("Opp. FT rate",F.def.ftr,avg("ftr"),lo,"")}</tbody></table></div>
    <p class="muted" style="font-size:13px">Dean Oliver's Four Factors: shooting, turnovers, offensive rebounding and getting to the line decide most games. Green beats the national average.</p></div>`;
}
function ffGame(L){
  if(!L||!L.box)return "";const g={box:L.box,score:L.score},A=sideTot(g,S.user),o=L.home===S.user?L.away:L.home,B=sideTot(g,o);
  const f=(s,x)=>{const r=ff(s);r.orb=s.orb+x.drb?s.orb/(s.orb+x.drb)*100:0;return r},a=f(A,B),b=f(B,A),poss=(possOf(A)+possOf(B))/2;
  return `<div class="tw"><table class="tbl ff4"><thead><tr><th>Four Factors</th><th class="n">${esc(T(S.user).abbr)}</th><th class="n">${esc(T(o).abbr)}</th></tr></thead><tbody>
    ${[["eFG%","efg",1],["TO%","tov",0],["OR%","orb",1],["FT rate","ftr",1]].map(([l,k,hi])=>`<tr><th>${l}</th><td class="n ${(hi?a[k]>b[k]:a[k]<b[k])?"up31":""}">${a[k].toFixed(1)}</td><td class="n">${b[k].toFixed(1)}</td></tr>`).join("")}
    <tr><th>Possessions</th><td class="n" colspan="2">${poss.toFixed(0)} · ${(A.pts/poss*100).toFixed(0)} vs ${(B.pts/poss*100).toFixed(0)} pts per 100</td></tr></tbody></table></div>`;
}
function oddsHTML(){
  if(!G25()||S.phase!=="regular")return "";const u=S.user,rc=record(u);let exp=rc.w;const rows=[];
  for(let d=S.day;d<DAYS;d++){const p=S.schedule[d].find(p=>p[0]===u||p[1]===u);if(!p)continue;const pH=winProb(p[0],p[1],p[2]>0),pr=p[0]===u?pH:1-pH,o=p[0]===u?p[1]:p[0];exp+=pr;
    rows.push(`<div class="od-r"><span class="sub">${esc(fmtDate(dayDate(d)))}</span><span>${p[2]?"vs":p[0]===u?"vs":"at"} ${esc(T(o).name)} ${S.vs&&S.vs[o]?`<span class="sub">${vsLine(o)} all-time</span>`:""}</span><span class="od-bar"><i style="width:${Math.round(pr*100)}%"></i></span><b class="num">${Math.round(pr*100)}%</b></div>`)}
  const n=rc.w+rc.l+rows.length,ew=Math.round(exp);
  return `<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>🔮 Projected record</h3><span class="tag">${ew}-${n-ew}</span></div><p class="sub">Win odds for every game left, based on current team ratings and home court. Projected conference finish: ${projConf()}.</p>${rows.join("")||'<p class="muted">Regular season complete.</p>'}</div>`;
}
function projConf(){const c=T(S.user).conf,ts=S.teams.filter(t=>t.conf===c).map(t=>t.id),ex={};
  for(const id of ts){const r=confRec(id);let e=r.w;for(let d=S.day;d<DAYS;d++){const p=S.schedule[d].find(p=>p[0]===id||p[1]===id);if(p&&T(p[0]).conf===T(p[1]).conf){const pH=winProb(p[0],p[1],p[2]>0);e+=p[0]===id?pH:1-pH}}ex[id]=e}
  const pos=ts.slice().sort((a,b)=>ex[b]-ex[a]).indexOf(S.user)+1;return `${pos}${["th","st","nd","rd"][pos%10>3||[11,12,13].includes(pos%100)?0:pos%10]} of ${ts.length}`}
function vsHTML(){
  const V=S.vs||{},rows=Object.entries(V).map(([id,r])=>({id:+id,...r})).filter(r=>T(r.id)).sort((a,b)=>(b.w+b.l)-(a.w+a.l)||b.w-a.w).slice(0,30);if(!rows.length)return "";
  return `<div class="panel"><h3>🆚 All-time records vs opponents <span class="sub">(your era)</span></h3><div class="tw"><table class="tbl"><thead><tr><th>Opponent</th><th class="n">Record</th><th class="n hm">Last</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td><span class="row" style="gap:8px;flex-wrap:nowrap">${badge(T(r.id))}${esc(T(r.id).name)}</span></td><td class="n"><b class="${r.w>r.l?"up31":r.l>r.w?"dn31":""}">${r.w}-${r.l}</b></td><td class="n hm">${r.last} · ${esc(r.lastS||"")}</td></tr>`).join("")}</tbody></table></div></div>`;
}
function ddLeadersHTML(){
  const L=S.teams.flatMap(t=>t.roster.map(p=>({p,t,d:ddOf(p)}))).filter(x=>x.d.dd>0).sort((a,b)=>b.d.dd-a.d.dd||b.d.td-a.d.td).slice(0,10);if(!L.length)return "";
  return `<div class="panel" data-c="amber"><h3>🔟 Double-double leaders</h3><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">DD</th><th class="n">TD</th><th class="n hm">Career DD</th></tr></thead><tbody>
    ${L.map(x=>`<tr class="${x.t.id===S.user?"me":""}"><td>${plink(x.p.id,x.p.n)} <span class="sub">${esc(x.t.abbr)}</span></td><td class="n"><b>${x.d.dd}</b></td><td class="n">${x.d.td}</td><td class="n hm">${x.d.cdd}</td></tr>`).join("")}</tbody></table></div></div>`;
}
function cardExtras32(ug){
  if(!G25())return "";const o=ug?(ug.h===S.user?ug.a:ug.h):null,s=streaks(),cl=clinch(),bits=[];
  if(o!=null&&S.vs&&S.vs[o])bits.push(`🆚 All-time vs ${esc(T(o).abbr)}: <b>${vsLine(o)}</b>`);
  if(s.cur)bits.push(`Streak: <b>${stkStr(s.cur)}</b>`);if(s.home>=3)bits.push(`🏟️ ${s.home} straight home wins`);
  if(cpRank(S.user)<=25)bits.push(`Coaches Poll: <b>#${cpRank(S.user)}</b>`);
  const E=effRatings();if(E.rE&&E.rE[S.user])bits.push(`Efficiency: <b>#${E.rE[S.user]}</b>`);
  return (bits.length?`<p class="sub x32">${bits.join(" · ")}</p>`:"")+(cl?`<div class="cl32 ${cl.k}">${cl.k==="won"||cl.k==="share"?"🏆":cl.k==="out"?"❌":"🔢"} ${cl.txt}</div>`:"");
}

function patch32(){
  const fg=finalizeGame;finalizeGame=function(g){const r=fg(g);try{if(G25()){ttAdd(g);ddAdd(g)}}catch(e){}return r};
  const va=voteAP;voteAP=function(){va();try{if(G25())voteCoaches()}catch(e){}};
  const pr=playRound;playRound=function(r){const n0=S.results.length,before=clinch();const x=pr(r);try{if(G25()){for(const g0 of S.results.slice(n0)){const gm={...g0,winner:g0.hs>g0.as?g0.h:g0.a};vsAdd(gm);stkAdd(gm)}const c=clinch();
    if(c&&(c.k==="won"||c.k==="share")&&(!before||before.k!==c.k)){news(`🏆 ${c.txt.replace(/<[^>]+>/g,"")}`);gtoast("🏆","Clinched",c.k==="won"?"Outright conference title":"A share of the title","#ffd34d")}}}catch(e){}return x};
  const tt=tabTop25;tabTop25=function(){const w=S.poll||"ap";if(G25()&&w==="coaches")return coachesHTML();if(G25()&&w==="eff")return effHTML();
    let h=tt();if(G25())h=h.replace(/<div class="aggr">[\s\S]*?<\/div>/,pollToggle(w));return h};
  const ts=tabSchedule;tabSchedule=function(){return ts()+oddsHTML()};
  const tl=tabLeaders;tabLeaders=function(){return tl()+(G25()?ffHTML()+ddLeadersHTML():"")};
  const th=tabHistory;tabHistory=function(){return th()+(G25()?vsHTML():"")};
  const nc=nextCard;nextCard=function(){const h=nc();try{if(G25()){const x=cardExtras32(userGame());if(x&&h.includes('<div class="gd-chips">'))return h.replace('<div class="gd-chips">',x+'<div class="gd-chips">');return h+x}}catch(e){}return h};
  const lg=lastGameHTML;lastGameHTML=function(){const h=lg();try{if(G25()&&S.lastGame&&h.includes('<div class="grid2"')){return h.replace('<div class="grid2"',ffGame(S.lastGame)+'<div class="grid2"')}}catch(e){}return h};
  const rp=renderPlayer;renderPlayer=function(){rp();try{const f=findPlayer(S.pv);const el=app.querySelector&&app.querySelector(".phead");if(f&&f.live&&el&&el.insertAdjacentHTML){const d=ddOf(f.p);if(d.dd||d.cdd)el.insertAdjacentHTML("afterend",`<div class="panel"><p>🔟 <b>Double-doubles:</b> ${d.dd} this season${d.td?` · <b>Triple-doubles:</b> ${d.td}`:""} · Career: ${d.cdd} DD${d.ctd?`, ${d.ctd} TD`:""}</p></div>`)}}catch(e){}};
}
