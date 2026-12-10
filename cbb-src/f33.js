// ===================== GAME DAY & SEASON =====================
// Attendance and sellouts, guarantee games, theme nights, the availability report, keys to the game,
// the midseason report card, the season recap and game-flow stats.
const fmtN=n=>Math.round(n).toLocaleString("en-US");

// ---------- Attendance ----------
function tnOn(r){try{const X=ss();return !!(X&&X.theme&&X.theme[gameKey({h:r.h,a:r.a,label:r.label})])}catch(e){return false}}
function attFill(r,tid){
  const t=T(tid),o=r.h===tid?r.a:r.h;let f;
  if(tid===S.user&&S.fin)f=fillAt(S.fin.price);else f=clamp(.42+t.pres*.1+(rankOf(tid)<=25?.08:0),.2,1);
  if(rankOf(o)<=25)f+=.08;if(rivalryOf(r.h,r.a))f+=.1;if(T(o).conf===t.conf)f+=.03;
  if(r.day!=null){const dt=dayDate(r.day),wd=dt.getUTCDay(),m=dt.getUTCMonth(),dd=dt.getUTCDate();if(wd===0||wd===6)f+=.04;if((m===11&&dd>=20)||(m===0&&dd<=2))f-=.07;}if(r.h===S.user&&tnOn(r))f+=.05;
  return clamp(f,.15,1);
}
function attOf(r,tid){const t=T(tid??r.h),f=attFill(r,t.id);return f>=.995?t.cap:Math.min(t.cap-1-(fhash(r.h+"x"+r.a)%40),Math.round(t.cap*f*(.97+((fhash(r.h+"-"+r.a+"-"+r.day)%60)/1000))))}
function attS(){if(!S.att||S.att.season!==S.season)S.att={season:S.season,g:[],sell:0,best:(S.att&&S.att.best)||0,bestS:(S.att&&S.att.bestS)||null,streak:(S.att&&S.att.streak)||0};return S.att}
function attAdd(r){
  if(!G25()||r.h!==S.user||r.neutral||r.type!=="reg")return;const A=attS(),n=attOf(r,S.user),sell=n>=T(S.user).cap;A.g.push({d:r.day,o:r.a,n,sell});
  if(sell){A.sell++;A.streak++;if(A.streak%5===0)news(`🎟️ ${A.streak} straight sellouts at ${T(S.user).arena||"home"}.`)}else A.streak=0;
  if(n>A.best){if(A.best)news(`🎟️ Record crowd: ${fmtN(n)} packed the building vs ${T(r.a).name}.`);A.best=n;A.bestS=`${seasonLabel(S.season)} vs ${T(r.a).abbr}`}
  S.lastAtt={key:`${r.h}-${r.a}-${r.hs}-${r.as}`,n,sell};
}
function attHTML(){
  if(!G25())return "";const A=attS(),t=T(S.user),avg=A.g.length?A.g.reduce((s,x)=>s+x.n,0)/A.g.length:0;
  return `<div class="panel" data-c="blue"><h3>🎟️ Attendance · ${seasonLabel(S.season)}</h3><div class="kv"><span>Capacity <b>${fmtN(t.cap)}</b></span><span>Average <b>${A.g.length?fmtN(avg):"–"}</b></span><span>Sellouts <b>${A.sell} of ${A.g.length}</b></span><span>Sellout streak <b>${A.streak}</b></span><span>Record crowd <b>${A.best?fmtN(A.best):"–"}</b></span></div>
    ${A.g.length?`<div class="att-g">${A.g.map(x=>`<span title="${esc(T(x.o).name)}" class="${x.sell?"sell":""}"><i style="height:${Math.round(x.n/t.cap*100)}%"></i><b>${esc(T(x.o).abbr)}</b></span>`).join("")}</div>`:""}
    <p class="sub">Ranked opponents, rivals, weekends and theme nights draw bigger crowds. Games over winter break, when students are home, draw smaller ones. Ticket prices live in Finances.${A.bestS?` Record: ${esc(A.bestS)}.`:""}</p></div>`;
}

// ---------- Guarantee games ----------
function guarAdd(r){
  if(!G25()||!S.fin||r.type!=="reg"||r.neutral||(r.h!==S.user&&r.a!==S.user))return;const u=S.user,o=r.h===u?r.a:r.h;if(T(o).conf===T(u).conf)return;
  const tu=tierOf(T(u)),to=tierOf(T(o));if(tu===to)return;
  const G=S.guar&&S.guar.season===S.season?S.guar:(S.guar={season:S.season,g:[]});
  if(r.h===u&&to>tu){const amt=-[0,.06,.08,.095][to]*(tu===0?1:.75);ledAdd("guar",amt);G.g.push({o,amt})}
  else if(r.a===u&&tu>to){const amt=[0,.06,.08,.095][tu]*(to===0?1:.75);ledAdd("guar",amt);G.g.push({o,amt});news(`💵 ${T(o).name} paid you a $${Math.round(amt*1000)}K guarantee to make the trip.`)}
}
function guarHTML(){const G=S.guar&&S.guar.season===S.season?S.guar:null;if(!G||!G.g.length)return `<div class="panel"><h3>💵 Guarantee games</h3><p class="muted">Bigger programs pay smaller ones to come play non-conference games on their floor (a "buy game"). Payments show up here once you play one.</p></div>`;
  const net=G.g.reduce((s,x)=>s+x.amt,0);
  return `<div class="panel"><h3>💵 Guarantee games · net ${M$(net)}</h3>${G.g.map(x=>`<div class="rb-r"><span>${x.amt<0?"Paid":"Received from"} ${esc(T(x.o).name)}</span><b class="num ${x.amt<0?"dn31":"up31"}">${x.amt<0?"-":"+"}$${Math.round(Math.abs(x.amt)*1000)}K</b></div>`).join("")}<p class="sub">Bigger programs pay smaller ones to visit. Low-majors fund a good chunk of their budget this way.</p></div>`}

// ---------- Availability report ----------
function availList(tid){const out=[];for(const p of T(tid).roster){
  if(p.inj)out.push([p,"Out",p.injT&&p.injT.n?`${p.injT.n} · ${p.inj>=30?"season":p.inj+"g"}`:`${p.inj}g`]);
  else if(p.acad)out.push([p,"Out",`Academic · ${p.acad}g`]);else if(p.rsNow)out.push([p,"Out","Redshirt"]);else if(p.susp)out.push([p,"Out","Suspended"])}return out}
function availHTML(ug){
  if(!ug)return "";const rows=[ug.a,ug.h].map(id=>{const L=availList(id);return `<div><b>${esc(T(id).abbr)}</b> ${L.length?L.map(([p,s,why])=>`<span class="av31"><span class="tag bad">${s}</span> ${esc(p.n)} <span class="sub">${esc(why)}</span></span>`).join(""):'<span class="sub">No players listed</span>'}</div>`}).join("");
  return `<details class="av-d"><summary>📋 Availability report</summary><div class="av-r">${rows}</div></details>`;
}

// ---------- Keys to the game ----------
function keysFor(ug){
  if(!ug||!G25())return null;const gk=gameKey(ug)+S.season;if(S.keys&&S.keys.gk===gk)return S.keys;
  const u=S.user,o=ug.h===u?ug.a:ug.h,tt=ttS().t,ro=tt[o],ru=tt[u],K=[];
  if(ro&&ro.g>=3){const F=fourFactors(ro),E=effRatings(),avgT=E.lt||70,tO=ro.poss/ro.g,tU=ru&&ru.g?ru.poss/ru.g:avgT;
    if(F.off.orb>=32)K.push({k:"orb",t:`Win the glass. ${T(o).abbr} grab ${F.off.orb.toFixed(0)}% of their misses. Hold them under 30%.`,v:30});
    if(ro.tpa/ro.fga>=.38)K.push({k:"tp",t:`Run them off the line. They take ${Math.round(ro.tpa/ro.fga*100)}% of their shots from three. Hold them under 34%.`,v:34});
    if(F.def.tov>=19)K.push({k:"to",t:`Value the ball. Their defense forces turnovers on ${F.def.tov.toFixed(0)}% of trips. Stay under 12.`,v:12});
    if(F.def.ftr>=34)K.push({k:"ft",t:`Attack the rim. They foul a lot. Get 20+ free-throw attempts.`,v:20});
    if(Math.abs(tO-tU)>=4)K.push(tU<tO?{k:"slow",t:`Control the pace. Keep it under ${Math.round((tO+tU)/2)} possessions.`,v:Math.round((tO+tU)/2)}:{k:"fast",t:`Push the pace. Get it over ${Math.round((tO+tU)/2)} possessions.`,v:Math.round((tO+tU)/2)})}
  const fill=[{k:"efg",t:"Shoot it well. Get to 52% effective field-goal shooting.",v:52},{k:"to",t:"Value the ball. Stay under 12 turnovers.",v:12},{k:"orb",t:"Win the glass. Hold them under 30% offensive rebounding.",v:30},{k:"fg",t:"Defend without fouling. Hold them under 42% from the field.",v:42}];
  for(const f of fill){if(K.length>=3)break;if(!K.some(x=>x.k===f.k))K.push(f)}
  S.keys={gk,o,list:K.slice(0,3)};return S.keys;
}
function keysEval(L){
  const K=S.keys;if(!K||!L||!L.box)return null;const u=S.user,o=L.home===u?L.away:L.home;if(o!==K.o)return null;const g={box:L.box,score:L.score},A=sideTot(g,u),B=sideTot(g,o),poss=(possOf(A)+possOf(B))/2;
  const res=K.list.map(k=>{let v,ok;
    if(k.k==="orb"){v=B.orb+A.drb?B.orb/(B.orb+A.drb)*100:0;ok=v<k.v}else if(k.k==="tp"){v=B.tpa?B.tpm/B.tpa*100:0;ok=v<k.v}else if(k.k==="to"){v=A.to;ok=v<k.v}
    else if(k.k==="ft"){v=A.fta;ok=v>=k.v}else if(k.k==="slow"){v=poss;ok=v<k.v}else if(k.k==="fast"){v=poss;ok=v>k.v}else if(k.k==="efg"){v=A.fga?(A.fgm+.5*A.tpm)/A.fga*100:0;ok=v>=k.v}else{v=B.fga?B.fgm/B.fga*100:0;ok=v<k.v}
    return {...k,got:v,ok}});return res;
}
function keysHTML(ug){const K=keysFor(ug);if(!K)return "";return `<div class="keys33"><b>🔑 Keys to the game</b>${K.list.map((k,i)=>`<div>${i+1}. ${esc(k.t)}</div>`).join("")}</div>`}
function keysResHTML(){const L=S.lastGame,R=S.keysRes;if(!L||!R||R.key!==`${L.home}-${L.away}-${L.score[L.home]}`)return "";const n=R.list.filter(k=>k.ok).length;
  return `<div class="keys33"><b>🔑 Keys: ${n} of ${R.list.length} met</b>${R.list.map(k=>`<div>${k.ok?"✅":"❌"} ${esc(k.t.split(". ")[0])} <span class="sub">(${k.got.toFixed(k.k==="to"||k.k==="ft"?0:1)})</span></div>`).join("")}</div>`}

// ---------- Game flow ----------
function flowStats(L){
  const u=S.user,o=L.home===u?L.away:L.home;let ties=0,prev=null;for(const [,m] of L.flow||[]){if(m===0&&prev!==null&&prev!==0)ties++;prev=m}
  const paint=id=>(L.shots||[]).filter(s=>s[3]===id&&s[2]&&(s[0]<190||s[0]>750)&&s[1]>=190&&s[1]<=310).length*2;
  const bench=id=>{const st=new Set(starters(T(id)).map(p=>p.id));let b=0;for(const p of T(id).roster)if(!st.has(p.id)&&L.box[p.id])b+=L.box[p.id].pts||0;return b};
  return {u,o,lead:[L.lead?L.lead[u]||0:0,L.lead?L.lead[o]||0:0],lc:L.lc||0,ties,paint:[paint(u),paint(o)],bench:[bench(u),bench(o)],tracked:(L.shots||[]).length>20};
}
function flowHTML(L){if(!L||!L.box)return "";const F=flowStats(L),r=(l,a,b)=>`<tr><th>${l}</th><td class="n">${a}</td><td class="n">${b}</td></tr>`;
  return `<div class="tw"><table class="tbl ff4"><thead><tr><th>Game flow</th><th class="n">${esc(T(F.u).abbr)}</th><th class="n">${esc(T(F.o).abbr)}</th></tr></thead><tbody>${r("Largest lead",F.lead[0],F.lead[1])}${F.tracked?r("Points in the paint",F.paint[0],F.paint[1]):""}${r("Bench points",F.bench[0],F.bench[1])}<tr><th>Lead changes · ties</th><td class="n" colspan="2">${F.lc} · ${F.ties}</td></tr></tbody></table></div>`}

// ---------- Midseason report card ----------
function grade(rank,n){const p=rank/n;return p<=.03?"A+":p<=.08?"A":p<=.15?"A-":p<=.25?"B+":p<=.35?"B":p<=.45?"B-":p<=.55?"C+":p<=.65?"C":p<=.75?"C-":p<=.85?"D":"F"}
function midReport(){
  if(!G25())return;const E=effRatings(),u=S.user,n=E.rows.length;if(!n||!E.rO[u])return;const tt=ttS().t,all=Object.entries(tt).filter(([,r])=>r.g);
  const rk=(f,desc)=>{const v=all.map(([id,r])=>[+id,f(r)]).sort((a,b)=>desc?b[1]-a[1]:a[1]-b[1]);return v.findIndex(x=>x[0]===u)+1};
  const exp=S.pre&&S.pre.exp&&S.pre.exp[u]!=null?S.pre.exp[u]*(gamesPlayed(u)/DAYS):null,rc=record(u);
  const G=[["Offense",grade(E.rO[u],n)],["Defense",grade(E.rD[u],n)],["Shooting",grade(rk(r=>fourFactors(r).off.efg,1),all.length)],["Ball security",grade(rk(r=>fourFactors(r).off.tov,0),all.length)],["Rebounding",grade(rk(r=>fourFactors(r).off.orb+(100-fourFactors(r).def.orb),1),all.length)],["Chemistry",grade(Math.max(1,Math.round((100-chem(u))/100*n)),n)]];
  const vs=exp==null?null:rc.w-exp,ov=vs==null?"":vs>=2?"Ahead of where people expected.":vs<=-2?"Behind where people expected.":"Right about where people expected.";
  const best=G.slice().sort((a,b)=>"ABCDF".indexOf(a[1][0])-"ABCDF".indexOf(b[1][0]))[0],worst=G.slice().sort((a,b)=>"ABCDF".indexOf(b[1][0])-"ABCDF".indexOf(a[1][0]))[0];
  S.mid={season:S.season,rec:recStr(u),G,note:`${ov} Best area: ${best[0].toLowerCase()} (${best[1]}). Biggest worry: ${worst[0].toLowerCase()} (${worst[1]}).`,seen:false};
  news(`📝 Midseason report card is in: ${G.map(g=>`${g[0]} ${g[1]}`).join(", ")}.`);
}
function midHTML(force){const M=S.mid;if(!M||M.season!==S.season||(!force&&M.seen))return "";
  return `<div class="panel mid33" data-c="amber"><div class="row" style="justify-content:space-between"><h3>📝 Midseason report card · ${esc(M.rec)}</h3>${force?"":`<button class="linkbtn" data-act="midSeen">Dismiss</button>`}</div>
    <div class="mid-g">${M.G.map(([l,g])=>`<div><b class="gr gr-${g[0]}">${g}</b><span>${l}</span></div>`).join("")}</div><p class="sub">${esc(M.note)} Grades rank you against every team in the country at the start of conference play.</p></div>`}

// ---------- Season recap ----------
function buildRecap(){
  if(!G25())return;const u=S.user,me=T(u),rc=record(u),cr=confRec(u),G=S.results.filter(g=>g.h===u||g.a===u),NR=rankData().netRank;
  const won=g=>(g.h===u?g.hs>g.as:g.as>g.hs),opp=g=>g.h===u?g.a:g.h,sc=g=>g.h===u?`${g.hs}-${g.as}`:`${g.as}-${g.hs}`;
  const wins=G.filter(won).sort((a,b)=>NR[opp(a)]-NR[opp(b)]),losses=G.filter(g=>!won(g)).sort((a,b)=>NR[opp(b)]-NR[opp(a)]);
  const P=me.roster.filter(p=>p.s.g),lead=k=>{const x=P.slice().sort((a,b)=>(k==="reb"?(b.s.orb+b.s.drb)/b.s.g-(a.s.orb+a.s.drb)/a.s.g:b.s[k]/b.s.g-a.s[k]/a.s.g))[0];return x?{n:x.n,v:((k==="reb"?x.s.orb+x.s.drb:x.s[k])/x.s.g).toFixed(1)}:null};
  const mvp=P.slice().sort((a,b)=>awScore(b)-awScore(a))[0],A=S.att&&S.att.season===S.season?S.att:null,st=streaks();
  const R={season:S.season,rec:`${rc.w}-${rc.l}`,conf:`${cr.w}-${cr.l}`,net:NR[u],ap:rankOf(u),result:ncaaResult?ncaaResult(u):"",mvp:mvp?mvp.n:null,pts:lead("pts"),reb:lead("reb"),ast:lead("ast"),
    best:wins[0]?`${sc(wins[0])} vs ${T(opp(wins[0])).name} (NET ${NR[opp(wins[0])]})`:null,worst:losses[0]?`${sc(losses[0])} vs ${T(opp(losses[0])).name} (NET ${NR[opp(losses[0])]})`:null,
    streak:st.best,att:A&&A.g.length?Math.round(A.g.reduce((s,x)=>s+x.n,0)/A.g.length):null,sell:A?A.sell:0,eff:effRatings().rE[u]||null};
  S.recaps=[R,...(S.recaps||[]).filter(x=>x.season!==R.season)].slice(0,12);
}
function recapCard(R,open){const li=(l,v)=>v!=null&&v!==""?`<div class="rb-r"><span>${l}</span><b>${typeof v==="string"?esc(v):v}</b></div>`:"";
  return `<details class="rc33" ${open?"open":""}><summary><b>${seasonLabel(R.season)}</b> · ${R.rec} (${R.conf})${R.result?` · ${esc(R.result)}`:""}</summary>
    ${li("Season MVP",R.mvp)}${R.pts?li("Scoring leader",`${R.pts.n} · ${R.pts.v} ppg`):""}${R.reb?li("Rebounding leader",`${R.reb.n} · ${R.reb.v} rpg`):""}${R.ast?li("Assists leader",`${R.ast.n} · ${R.ast.v} apg`):""}
    ${li("Best win",R.best)}${li("Worst loss",R.worst)}${li("Longest win streak",R.streak)}${li("Final NET",R.net?"#"+R.net:null)}${li("Final AP",R.ap<=25?"#"+R.ap:"Unranked")}${li("Efficiency rank",R.eff?"#"+R.eff:null)}${li("Home attendance",R.att?`${fmtN(R.att)} avg · ${R.sell} sellouts`:null)}</details>`}
function recapsHTML(){const L=S.recaps||[];if(!L.length)return "";return `<div class="panel" data-c="amber"><h3>📓 Season recaps</h3>${L.map((R,i)=>recapCard(R,i===0)).join("")}</div>`}



// ---------- NCAA team sheet ----------
function ncSos(){const RD=rankData(),acc={};for(const g of S.results){if(g.type!=="reg")continue;if(T(g.h).conf===T(g.a).conf)continue;for(const [me,o] of [[g.h,g.a],[g.a,g.h]]){const a=acc[me]||(acc[me]={s:0,n:0});a.s+=RD.str[o];a.n++}}
  const ids=Object.keys(acc).map(Number).sort((a,b)=>acc[b].s/acc[b].n-acc[a].s/acc[a].n),rk={};ids.forEach((id,i)=>rk[id]=i+1);return rk}
function sheetHTML(tid){
  const u=tid??S.user,RD=rankData(),NR=RD.netRank,G=S.results.filter(g=>g.h===u||g.a===u),won=g=>(g.h===u?g.hs>g.as:g.as>g.hs),o=g=>g.h===u?g.a:g.h,site=g=>g.neutral?"n":g.h===u?"h":"a";
  const rec=f=>{const L=G.filter(f);const w=L.filter(won).length;return `${w}-${L.length-w}`},last10=G.slice(-10),q=RD.q[u],nc=ncSos();
  const qg=k=>G.filter(g=>quadOf(NR[o(g)],site(g))===k).sort((a,b)=>NR[o(a)]-NR[o(b)]);
  const cell=g=>`<span class="ts-g ${won(g)?"w":"l"}">${site(g)==="a"?"@":site(g)==="n"?"N ":""}${esc(T(o(g)).abbr)} <span class="sub">${NR[o(g)]}</span> ${won(g)?"W":"L"} ${g.h===u?g.hs:g.as}-${g.h===u?g.as:g.hs}</span>`;
  const kv=(l,v)=>`<span>${l} <b>${v}</b></span>`;
  return `<div class="panel"><div class="row" style="justify-content:space-between"><h3>📄 NCAA team sheet · ${esc(T(u).name)}</h3>${typeof pollToggle==="function"?pollToggle("sheet"):""}</div>
    <div class="kv">${kv("Record",recStr(u))}${kv("Conference",(r=>`${r.w}-${r.l}`)(confRec(u)))}${kv("NET",`#${NR[u]}`)}${kv("AP",rankOf(u)<=25?"#"+rankOf(u):"NR")}${kv("SOS",`#${RD.sosRank[u]}`)}${kv("Non-conf SOS",nc[u]?`#${nc[u]}`:"–")}${kv("Home",rec(g=>site(g)==="h"))}${kv("Road",rec(g=>site(g)==="a"))}${kv("Neutral",rec(g=>site(g)==="n"))}${kv("Last 10",rec(g=>last10.includes(g)))}</div>
    ${[1,2,3,4].map(k=>`<div class="ts-q"><b>Quad ${k} · ${q.w[k-1]}-${q.l[k-1]}</b><div>${qg(k).map(cell).join("")||'<span class="sub">No games</span>'}</div></div>`).join("")}
    <p class="sub">The selection committee's one-page résumé. Quadrants use the opponent's NET and where the game was played: Quad 1 is NET 1-30 at home, 1-50 neutral or 1-75 away (scaled to this field). Numbers after each opponent are their NET rank.</p></div>`;
}

function patch33(){
  if(typeof POLL_TABS!=="undefined"&&!POLL_TABS.some(x=>x[0]==="sheet"))POLL_TABS.splice(3,0,["sheet","Team sheet"]);
  const t25=tabTop25;tabTop25=function(){if(G25()&&(S.poll||"ap")==="sheet")return sheetHTML();return t25()};
  const pr=playRound;playRound=function(r){const n0=S.results.length,ph=S.phase,d=S.day,ug=userGame();if(ug&&G25())keysFor(ug);const x=pr(r);
    try{if(G25()){for(const g0 of S.results.slice(n0)){attAdd(g0);guarAdd(g0);}
      const L=S.lastGame;if(ug&&L&&S.keys){const res=keysEval(L);if(res)S.keysRes={key:`${L.home}-${L.away}-${L.score[L.home]}`,list:res}}
      if(ph==="regular"&&d===NC_DAYS-1)midReport()}}catch(e){}return x};
  const bo=beginOffseason;beginOffseason=function(){try{buildRecap()}catch(e){}bo()};
  const nc=nextCard;nextCard=function(){let h=nc();try{if(G25()){const ug=userGame();const x=(ug?keysHTML(ug)+availHTML(ug):"");if(h.includes('<div class="gd-chips">'))h=h.replace('<div class="gd-chips">',x+'<div class="gd-chips">');else h+=x;h=midHTML(false)+h}}catch(e){}return h};
  const lg=lastGameHTML;lastGameHTML=function(){let h=lg();try{if(G25()&&S.lastGame){const L=S.lastGame,a=S.lastAtt&&S.lastAtt.key===`${L.home}-${L.away}-${L.score[L.home]}-${L.score[L.away]}`?S.lastAtt:null;
    const ins=keysResHTML()+(L.home===S.user&&a?`<p class="sub">🎟️ Attendance: ${fmtN(a.n)}${a.sell?" (sellout)":""}</p>`:"");if(h.includes("<details>"))h=h.replace("<details>",ins+"<details>");
    if(h.includes('<div class="grid2"'))h=h.replace('<div class="grid2"',flowHTML(L)+'<div class="grid2"')}}catch(e){}return h};
  const ta=tabArena;tabArena=function(){return attHTML()+ta()};
  const fh=finHTML;finHTML=function(){return fh()+(G25()?guarHTML():"")};
  const th=tabHistory;tabHistory=function(){return (G25()?recapsHTML():"")+th()};
  const tc=tabCoach;tabCoach=function(){return (G25()?midHTML(true):"")+tc()};
  Object.assign(ACT,{
    midSeen(){if(S.mid)S.mid.seen=true},
  });
}
