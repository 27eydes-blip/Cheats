// ===================== RANKINGS: RESUME MATTERS + A PROFESSIONAL POLL BOARD =====================
// Voters and the NET now reward who you beat and where, from the first week. A bad team that beats two
// top-five teams gets ranked. Talent still matters, but the resume does more of the talking.

function resume38(RD){
  const ids=S.teams.map(t=>t.id),order=ids.slice().sort((a,b)=>RD.str[b]-RD.str[a]),sr={};order.forEach((id,k)=>sr[id]=k+1);
  const res={},qw={},t10={},t5={};ids.forEach(i=>{res[i]=0;qw[i]=[];t10[i]=0;t5[i]=0});
  for(const g of S.results){const hw=g.hs>g.as,w=hw?g.h:g.a,l=hw?g.a:g.h,site=g.neutral?1.1:w===g.a?1.25:1,K=g.rk38,lr=Math.min(sr[l],K?(l===g.h?K[0]:K[1]):999),wr=Math.max(sr[w],K?Math.min(sr[w],(w===g.h?K[0]:K[1])+60):0);
    const v=lr<=5?5:lr<=10?4:lr<=25?2.8:lr<=50?1.3:lr<=100?.3:0;if(v){res[w]+=v*site;if(lr<=25)qw[w].push(l);if(lr<=10)t10[w]++;if(lr<=5)t5[w]++}
    const bad=wr>200?-2.6:wr>130?-1.6:wr>80?-.6:0;if(bad)res[l]+=bad*(g.neutral?.9:l===g.h?1.2:.8)}
  return {res,qw,sr,t10,t5};
}
function adj38(RD){
  if(RD.adj38)return RD;RD.adj38=true;const ids=S.teams.map(t=>t.id),R=resume38(RD),n={},L={};ids.forEach(i=>{n[i]=0;L[i]=record(i).l});for(const g of S.results){n[g.h]++;n[g.a]++}
  const sv=ids.map(i=>RD.sos[i]),mean=sv.reduce((s,x)=>s+x,0)/Math.max(1,sv.length);
  ids.forEach(i=>{const k=Math.min(n[i],10)/10;
    RD.ap[i]+=R.res[i]*.6+(n[i]>=3?(RD.sos[i]-mean)*.35*k:0);
    RD.net[i]+=RD.q[i].w[0]*.35+(n[i]?(RD.sos[i]-mean)*.2:0)});
  // Voters don't ignore a team that just knocked off two of the best teams in the country.
  const srt=ids.map(i=>RD.ap[i]).sort((a,b)=>b-a),at=r=>srt[Math.min(srt.length-1,r-1)];
  ids.forEach(i=>{const t10=R.t10[i],t5=R.t5[i];
    if(t10>=2&&L[i]<=1)RD.ap[i]=Math.max(RD.ap[i],at(t5>=2?9:15)+.01);
    else if(t10>=3&&L[i]<=3)RD.ap[i]=Math.max(RD.ap[i],at(19)+.01);
    else if(t5>=1&&L[i]===0)RD.ap[i]=Math.max(RD.ap[i],at(25)+.01)});
  RD.order=ids.slice().sort((a,b)=>RD.ap[b]-RD.ap[a]);
  RD.netOrder=ids.slice().sort((a,b)=>RD.net[b]-RD.net[a]);RD.netRank={};RD.netOrder.forEach((id,k)=>RD.netRank[id]=k+1);
  RD.res38=R;return RD;
}

// ---------- Poll board ----------
function lastRes38(id){for(let i=S.results.length-1;i>=0;i--){const g=S.results[i];if(g.h===id||g.a===id)return g}return null}
function nextOpp38(id){if(S.phase!=="regular"||!S.schedule||!S.schedule[S.day])return null;const p=S.schedule[S.day].find(p=>p[0]===id||p[1]===id);return p?{o:p[0]===id?p[1]:p[0],home:p[0]===id&&!p[2],n:!!p[2]}:null}
function apBoard(toggle){
  const A=S.ap||{pts:{},fpv:{},prev:{}},RD=rankData(),ids=rankIds(),top=ids.slice(0,25),u=S.user,prev=A.prev||{},started=S.results.length>0;
  const move=(id,i)=>{const pr=prev[id];if(!started)return {c:"",t:""};if(!pr||pr>25)return {c:"new",t:"NEW"};const d=pr-(i+1);return d>0?{c:"up",t:"▲"+d}:d<0?{c:"dn",t:"▼"+(-d)}:{c:"",t:"—"}};
  const drop=started?Object.keys(prev).map(Number).filter(id=>prev[id]<=25&&!top.includes(id)).sort((a,b)=>prev[a]-prev[b]):[];
  const deltas=top.map((id,i)=>[id,prev[id]&&prev[id]<=25?prev[id]-(i+1):null]).filter(x=>x[1]!=null);
  const riser=deltas.slice().sort((a,b)=>b[1]-a[1])[0],faller=deltas.slice().sort((a,b)=>a[1]-b[1])[0];
  const others=ids.slice(25).filter(id=>(A.pts[id]||0)>0).slice(0,12);
  const res=id=>{const g=lastRes38(id);if(!g)return "";const me=g.h===id?g.hs:g.as,th=g.h===id?g.as:g.hs,o=g.h===id?g.a:g.h,rk=rankOf(o);return `<span class="${me>th?"w":"l"}">${me>th?"W":"L"}</span> ${me}-${th} ${g.neutral?"vs":g.h===id?"vs":"at"} ${rk<=25?`<i>#${rk}</i> `:""}${esc(T(o).abbr)}`};
  const nxt=id=>{const x=nextOpp38(id);if(!x)return "";const rk=rankOf(x.o);return `Next: ${x.n?"vs":x.home?"vs":"at"} ${rk<=25?`#${rk} `:""}${esc(T(x.o).abbr)}`};
  const q1=id=>RD.res38?RD.res38.qw[id].length:0;
  const hi=[A.fpv&&top[0]!=null?[`No. 1`,`${esc(T(top[0]).name)}${A.fpv[top[0]]?` · ${A.fpv[top[0]]} first-place votes`:""}`]:null,
    riser&&riser[1]>=2?[`Biggest climb`,`${esc(T(riser[0]).name)} ▲${riser[1]}`]:null,faller&&faller[1]<=-2?[`Biggest drop`,`${esc(T(faller[0]).name)} ▼${-faller[1]}`]:null,
    drop.length?[`Fell out`,drop.map(id=>esc(T(id).abbr)).join(", ")]:null].filter(Boolean);
  const row=(id,i)=>{const t=T(id),m=move(id,i),qn=q1(id);
    return `<div class="ap38-r ${id===u?"me":""}" style="--tc:${t.c1}"><span class="ap38-k">${i+1}</span><span class="ap38-m ${m.c}">${m.t}</span>
      <span class="ap38-t">${badge(t)}<span class="ap38-n"><button class="plink" data-act="teamView" data-id="${id}"><b>${esc(t.name)}</b>${A.fpv[id]?`<em>(${A.fpv[id]})</em>`:""}</button><span class="sub">${esc(CONFS[t.conf])}${qn?` · ${qn} win${qn===1?"":"s"} over ranked teams`:""}</span><span class="sub ap38-g">${res(id)}${res(id)&&nxt(id)?" · ":""}${nxt(id)}</span></span></span>
      <span class="ap38-rec"><b>${recStr(id)}</b><span class="sub">${(A.pts[id]||0).toLocaleString("en-US")} pts</span></span>
      <span class="ap38-x hm"><span class="sub">NET</span><b>${RD.netRank[id]}</b></span><span class="ap38-x hm"><span class="sub">SOS</span><b>${RD.sosRank[id]}</b></span></div>`};
  const mine=rankOf(u);
  return `<div class="panel ap38"><div class="ap38-h"><div><span class="eyebrow">Associated Press · ${esc(phaseDate())}</span><h3>AP Top 25 · Week ${S.apWeek||1}</h3></div>${toggle}</div>
    ${hi.length?`<div class="ap38-hi">${hi.map(([k,v])=>`<div><span class="sub">${k}</span><b>${v}</b></div>`).join("")}</div>`:""}
    <div class="ap38-list">${top.map(row).join("")}</div>
    ${others.length?`<p class="ap38-o"><b>Others receiving votes:</b> ${others.map(id=>`<span class="${id===u?"me":""}">${esc(T(id).name)} ${A.pts[id]}</span>`).join(", ")}.</p>`:""}
    ${drop.length?`<p class="ap38-o"><b>Dropped out:</b> ${drop.map(id=>`${esc(T(id).name)} (${prev[id]})`).join(", ")}.</p>`:""}
    <p class="sub">62 media voters rank their top 25 each week. Wins over ranked teams, road wins and a tough schedule move voters from the first week on. Bad losses hurt. ${mine>25?`${esc(T(u).name)} are No. ${mine} in the voting.`:""}</p></div>`;
}

function patch38(){
  const pr=playRound;playRound=function(r){const n0=S.results.length,rk={};try{if(S.phase!=="h2h")for(const g of currentGames()){rk[g.h]=rankOf(g.h);rk[g.a]=rankOf(g.a)}}catch(e){}
    const x=pr(r);try{for(const g of S.results.slice(n0))if(rk[g.h]!=null)g.rk38=[rk[g.h],rk[g.a]]}catch(e){}return x};
  const rd=rankData;rankData=function(){const R=rd();try{if(S&&S.phase!=="h2h")adj38(R)}catch(e){}return R};
  const tt=tabTop25;tabTop25=function(){const w=S.poll||"ap";let h;
    if(w==="ap"&&S.phase!=="h2h"){const t=tt(),m=t.match(/<div class="aggr">[\s\S]*?<\/div>/);h=apBoard(m?m[0]:"")}else h=tt();
    return h.replace('<div class="aggr">','<div class="aggr pt38">')};
  Object.assign(ACT,{teamView(d){S.tv38=+d.id},teamClose(){S.tv38=null}});
  const rh=renderHub;renderHub=function(){rh();try{if(S.tv38!=null&&T(S.tv38)&&app.insertAdjacentHTML)app.insertAdjacentHTML("beforeend",teamPage38(S.tv38))}catch(e){}};
}

// ---------- Team scouting page (tap any team name in the poll) ----------
function teamPage38(id){
  const t=T(id);if(!t)return "";const RD=rankData(),cr=confRec(id),u=S.user,rk=rankOf(id);
  const ros=t.roster.slice().sort((a,b)=>b.ovr-a.ovr);
  const games=S.results.filter(g=>g.h===id||g.a===id).slice(-12).reverse();
  const vs=S.results.filter(g=>(g.h===id&&g.a===u)||(g.a===id&&g.h===u));
  return `<div class="tp38" role="dialog" aria-label="${esc(t.name)}"><div class="tp38-in panel">
    <div class="tp38-head" style="--t1:${t.c1};--t2:${t.c2}">${logo(t)}<div style="min-width:0"><span class="eyebrow">${esc(CONFS[t.conf])}${rk<=25?` · No. ${rk} AP`:""}</span><h2>${esc(t.name)}</h2>
      <span class="sub">${recStr(id)} (${cr.w}-${cr.l} conf) · NET ${RD.netRank[id]} · SOS ${RD.sosRank[id]} · OVR ${ovr(t)}</span></div><button class="btn ghost tp38-x" data-act="teamClose" aria-label="Close">✕</button></div>
    ${id===u?"":`<p class="sub">${vs.length?`You're ${vs.filter(g=>(g.hs>g.as?g.h:g.a)===u).length}-${vs.filter(g=>(g.hs>g.as?g.h:g.a)!==u).length} against them this season.`:"You haven't played them this season."}</p>`}
    <h3>Roster</h3><div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">Pos</th><th class="n">Yr</th><th class="n">OVR</th><th class="n">PPG</th><th class="n hm">RPG</th><th class="n hm">APG</th></tr></thead><tbody>
    ${ros.map(p=>{const s=perGame(p);return `<tr><td><button class="plink" data-act="player" data-id="${p.id}">${esc(p.n)}</button>${p.inj?' <span class="tag bad">Out</span>':""}</td><td class="n">${p.pos}</td><td class="n sub">${esc(clsLabel(p))}</td><td class="n"><b>${p.ovr}</b></td><td class="n">${p.s.g?s.ppg.toFixed(1):"–"}</td><td class="n hm">${p.s.g?s.rpg.toFixed(1):"–"}</td><td class="n hm">${p.s.g?s.apg.toFixed(1):"–"}</td></tr>`}).join("")}</tbody></table></div>
    ${games.length?`<h3>Recent results</h3><div class="tp38-g">${games.map(g=>{const me=g.h===id?g.hs:g.as,th=g.h===id?g.as:g.hs,o=g.h===id?g.a:g.h;return `<span class="${me>th?"w":"l"}"><b>${me>th?"W":"L"}</b> ${me}-${th} ${g.neutral?"vs":g.h===id?"vs":"at"} ${esc(T(o).abbr)}</span>`}).join("")}</div>`:""}
  </div></div>`;
}
