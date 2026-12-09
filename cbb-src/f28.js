// ===================== SEASONS, STATS & HISTORY =====================
// NIT and CBI, the program record book, conference and national awards, the draft stock tracker, deeper stats.

// ---------- NIT & CBI ----------
const PT_INFO={nit:{n:"NIT",size:32,rounds:["First Round","Second Round","Quarterfinals","Semifinals","Championship"],neutralFrom:3,pay:.3},cbi:{n:"CBI",size:16,rounds:["First Round","Quarterfinals","Semifinals","Championship"],neutralFrom:0,pay:.1}};
function seedOrder(n){let o=[1];while(o.length<n){const m=o.length*2+1;o=o.flatMap(s=>[s,m-s])}return o}
function ptSetup(){
  if(!G25()||!S.ncaa)return;const N=S.ncaa,field=new Set(Object.keys(N.seed).map(Number)),net=rankData().netOrder.filter(id=>!field.has(id));
  const regs=Object.values(S.regChamps||{}).filter(id=>!field.has(id)),nitIds=[...new Set([...regs.filter(id=>net.indexOf(id)<90),...net])].slice(0,32);
  const cbiIds=net.filter(id=>!nitIds.includes(id)).slice(0,16);
  const mk=(k,ids)=>{const ord=seedOrder(ids.length).map(s=>ids[s-1]);const seed={};ids.forEach((id,i)=>seed[id]=i+1);return {k,seed,alive:ord,round:0,champ:null,res:[]}};
  S.pt={season:S.season,nit:mk("nit",nitIds),cbi:mk("cbi",cbiIds)};
  for(const k of ["nit","cbi"]){const B=S.pt[k];if(B.seed[S.user])news(`🏀 You accepted a bid to the ${PT_INFO[k].n} as the No. ${B.seed[S.user]} seed.`)}
}
function ptGames(){
  const P=S.pt,N=S.ncaa;if(!P||P.season!==S.season||!N||S.phase!=="ncaa")return [];const out=[];
  for(const k of ["nit","cbi"]){const B=P[k],I=PT_INFO[k],r=N.round-1;if(B.champ!=null||r!==B.round||r<0||r>=I.rounds.length)continue;
    for(let i=0;i+1<B.alive.length;i+=2){let h=B.alive[i],a=B.alive[i+1];if(B.seed[a]<B.seed[h])[h,a]=[a,h];out.push({h,a,neutral:r>=I.neutralFrom,type:k,label:`${I.n} ${I.rounds[r]}`,pt:k})}}
  return out;
}
function ptAdvance(games){
  const P=S.pt;if(!P)return;
  for(const k of ["nit","cbi"]){const B=P[k],gs=games.filter(g=>g.pt===k);if(!gs.length)continue;const I=PT_INFO[k];
    B.res.push(gs.map(g=>({h:g.h,a:g.a,hs:g.hs,as:g.as,w:g.winner})));B.alive=B.alive.filter(id=>gs.some(g=>g.winner===id));
    const mine=gs.find(g=>g.h===S.user||g.a===S.user);if(mine&&mine.winner!==S.user){B.out=I.rounds[B.round];news(`Your season ends in the ${I.n} ${I.rounds[B.round]}.`)}
    B.round++;if(B.alive.length===1){B.champ=B.alive[0];news(B.champ===S.user?`🏆 ${T(S.user).name} win the ${I.n}!`:`${T(B.champ).name} win the ${I.n}.`)}}
}
function ptResult(){const P=S.pt;if(!P||P.season!==S.season)return null;for(const k of ["nit","cbi"]){const B=P[k];if(B.seed[S.user]==null)continue;const I=PT_INFO[k];return B.champ===S.user?`${I.n} Champions`:`${I.n} ${B.out||I.rounds[Math.max(0,B.round-1)]}`}return null}
function ptHTML(){
  const P=S.pt;if(!P||P.season!==S.season)return "";
  return ["nit","cbi"].map(k=>{const B=P[k],I=PT_INFO[k],rows=B.res.map((R,i)=>`<div class="pt-r"><b>${I.rounds[i]}</b>${R.map(g=>`<span class="${g.h===S.user||g.a===S.user?"me":""}">(${B.seed[g.w]}) ${esc(T(g.w).abbr)} def. (${B.seed[g.w===g.h?g.a:g.h]}) ${esc(T(g.w===g.h?g.a:g.h).abbr)} ${Math.max(g.hs,g.as)}-${Math.min(g.hs,g.as)}</span>`).join("")}</div>`).join("");
    return `<div class="panel" data-c="${k==="nit"?"amber":"blue"}"><div class="row" style="justify-content:space-between"><h3>${I.n} · ${B.seed.length||Object.keys(B.seed).length} teams</h3>${B.champ!=null?`<span class="tag good">Champion: ${esc(T(B.champ).name)}</span>`:`<span class="tag">${B.round<I.rounds.length?I.rounds[B.round]+" next":""}</span>`}</div>
      <p class="sub">Top seeds: ${Object.entries(B.seed).sort((a,b)=>a[1]-b[1]).slice(0,8).map(([id,s])=>`${s}. ${esc(T(+id).abbr)}`).join(" · ")}${B.seed[S.user]?` · <b>You: No. ${B.seed[S.user]}</b>`:""}</p>${rows||'<p class="muted">Games start with the NCAA first round.</p>'}</div>`}).join("");
}

// ---------- Record book ----------
function recSeedName(t,i){const h=fhash(t.abbr+"rec"+i);return `${FIRST[h%FIRST.length]} ${LAST[(h>>>8)%LAST.length]}`}
function recBook(tid){
  S.rec=S.rec||{};const t=T(tid);if(S.rec[tid])return S.rec[tid];const pr=clamp(t.pres,1,5),h=i=>fhash(t.abbr+"v"+i)%100/100,yr=i=>1975+Math.floor(fhash(t.abbr+"y"+i)%45);
  const R={car:{},single:{},season:{},club:[],seeded:true};
  const leg=(i,pts)=>({n:recSeedName(t,i),v:pts,season:yr(i),legend:true});
  R.single={pts:{...leg(1,Math.round(38+pr*2+h(1)*8)),opp:"(record)"},reb:{...leg(2,Math.round(17+h(2)*7))},ast:{...leg(3,Math.round(12+h(3)*5))},tpm:{...leg(4,Math.round(8+h(4)*4))},blk:{...leg(5,Math.round(8+h(5)*5))},stl:{...leg(6,Math.round(7+h(6)*4))}};
  R.season={pts:leg(7,Math.round(620+pr*45+h(7)*160)),ppg:{...leg(8,Math.round((21+pr*.9+h(8)*5)*10)/10)},reb:leg(9,Math.round(300+h(9)*120)),ast:leg(10,Math.round(190+h(10)*80)),tpm:leg(11,Math.round(90+h(11)*40))};
  const clubN=Math.round(6+pr*3+h(12)*6);for(let i=0;i<clubN;i++)R.club.push({n:recSeedName(t,20+i),pts:Math.round(1000+h(30+i)*1300),season:yr(20+i),legend:true});
  R.club.sort((a,b)=>b.pts-a.pts);R.careerTop={pts:{n:R.club[0].n,v:R.club[0].pts,legend:true}};R.wins={v:Math.round(22+pr*2.5+h(13)*5),season:yr(13),legend:true};
  S.rec[tid]=R;return R;
}
const curCareer=(R,p)=>{const c=R.car[p.id]||{pts:0,reb:0,ast:0,tpm:0,g:0};return {pts:c.pts+(p.s.pts||0),reb:c.reb+(p.s.orb||0)+(p.s.drb||0),ast:c.ast+(p.s.ast||0),tpm:c.tpm+(p.s.tpm||0),g:c.g+(p.s.g||0)}};
function recGame(){
  const L=S.lastGame;if(!G25()||!L||!L.box)return;const key=`${S.season}-${L.home}-${L.away}-${L.score[L.home]}-${L.score[L.away]}`;if(S.recKey===key)return;S.recKey=key;
  const R=recBook(S.user),me=T(S.user),o=L.home===S.user?L.away:L.home;
  for(const p of me.roster){const b=L.box[p.id];if(!b)continue;const vals={pts:b.pts,reb:(b.orb||0)+(b.drb||0),ast:b.ast,tpm:b.tpm,blk:b.blk,stl:b.stl};
    for(const k in vals){const r=R.single[k];if(vals[k]>r.v){R.single[k]={n:p.n,v:vals[k],season:S.season,opp:T(o).name,pid:p.id};gtoast("📜","School record",`${p.n}: ${vals[k]} ${k==="tpm"?"threes":k} vs ${T(o).abbr}`,"#ffd34d");news(`📜 SCHOOL RECORD: ${p.n} had ${vals[k]} ${({pts:"points",reb:"rebounds",ast:"assists",tpm:"threes",blk:"blocks",stl:"steals"})[k]} against ${T(o).name}, breaking the old mark of ${r.v}.`)}
      else if(k==="pts"&&vals.pts>=r.v-3&&vals.pts>=30)news(`📜 ${p.n} scored ${vals.pts}, just ${r.v-vals.pts+1} shy of the school record (${r.v}).`)}}
  // Career milestones and record watch.
  for(const p of me.roster){const c=curCareer(R,p),prev=c.pts-((L.box[p.id]||{}).pts||0);S.recAl=S.recAl||{};
    if(prev<1000&&c.pts>=1000&&!R.club.some(x=>x.pid===p.id)){R.club.push({n:p.n,pts:c.pts,season:S.season,pid:p.id});R.club.sort((a,b)=>b.pts-a.pts);gtoast("💯","1,000-point club",`${p.n} joins the club`,"#ffd34d");news(`💯 ${p.n} became the newest member of the ${me.name} 1,000-point club.`)}
    else if(c.pts<1000&&c.pts>=940&&!S.recAl[p.id+"k"]){S.recAl[p.id+"k"]=1;news(`📜 Record watch: ${p.n} is ${1000-c.pts} points from the 1,000-point club.`)}
    const top=R.careerTop.pts;if(c.pts>top.v&&top.pid!==p.id){R.careerTop.pts={n:p.n,v:c.pts,pid:p.id};gtoast("👑","All-time leading scorer",p.n,"#ffd34d");news(`👑 ${p.n} is now ${me.name}'s all-time leading scorer (${c.pts} points).`)}
    else if(top.pid!==p.id&&top.v-c.pts<=80&&top.v-c.pts>0&&!S.recAl[p.id+"c"]){S.recAl[p.id+"c"]=1;news(`📜 Record watch: ${p.n} is ${top.v-c.pts} points from the school career scoring record.`)}
    else if(top.pid===p.id)R.careerTop.pts.v=c.pts}
}
function recSeason(){
  if(!G25())return;const R=recBook(S.user),me=T(S.user),r=record(S.user);
  for(const p of me.roster){const s=p.s;if(!s.g)continue;const c=R.car[p.id]||(R.car[p.id]={n:p.n,pts:0,reb:0,ast:0,tpm:0,g:0,from:S.season});c.n=p.n;c.pts+=s.pts;c.reb+=s.orb+s.drb;c.ast+=s.ast;c.tpm+=s.tpm;c.g+=s.g;c.to=S.season;
    const sv={pts:s.pts,reb:s.orb+s.drb,ast:s.ast,tpm:s.tpm};for(const k in sv)if(sv[k]>R.season[k].v){R.season[k]={n:p.n,v:sv[k],season:S.season,pid:p.id};news(`📜 Single-season record: ${p.n}, ${sv[k]} ${({pts:"points",reb:"rebounds",ast:"assists",tpm:"threes"})[k]}.`)}
    if(s.g>=15&&s.pts/s.g>R.season.ppg.v){R.season.ppg={n:p.n,v:Math.round(s.pts/s.g*10)/10,season:S.season,pid:p.id}}}
  if(r.w>R.wins.v){R.wins={v:r.w,season:S.season};news(`📜 Program record: ${r.w} wins in a season.`)}
}
function recHTML(){
  if(!G25())return `<div class="panel"><p class="muted">The record book is for your own program.</p></div>`;const R=recBook(S.user),me=T(S.user),H=(S.history||[]).filter(h=>h.team===S.user);
  const cars=Object.entries(R.car).map(([id,c])=>({...c,id:+id}));for(const p of me.roster){const c=curCareer(R,p);const e=cars.find(x=>x.id===p.id);if(e)Object.assign(e,c,{n:p.n,cur:true});else cars.push({...c,n:p.n,id:p.id,cur:true})}
  const leaders=k=>{const L=cars.slice();if(k==="pts")R.club.filter(x=>x.legend).forEach(x=>L.push({n:x.n,pts:x.pts,legend:true}));return L.sort((a,b)=>(b[k]||0)-(a[k]||0)).slice(0,8)};
  const lb=(k,l)=>`<div><b class="sub">${l}</b>${leaders(k).map((x,i)=>`<div class="rb-r ${x.cur?"me":""}"><span>${i+1}. ${esc(x.n)}${x.legend?' <span class="sub">(legend)</span>':""}</span><b class="num">${x[k]||0}</b></div>`).join("")}</div>`;
  const rec=(o,l)=>`<div class="rb-r"><span>${l}</span><span><b class="num">${o.v}</b>${o.n?` · ${esc(o.n)}`:""}${o.season?` (${o.season})`:""}${o.opp&&!o.legend?` vs ${esc(o.opp)}`:""}</span></div>`;
  const watch=me.roster.map(p=>{const c=curCareer(R,p);return c.pts>=700&&c.pts<1000?`${esc(p.n)} needs ${1000-c.pts} for 1,000`:null}).filter(Boolean);
  return `<div class="panel" data-c="amber"><h3>📜 ${esc(me.name)} record book</h3>${watch.length?`<p><b>Record watch:</b> ${watch.join(" · ")}</p>`:""}
    <div class="rb-g">${lb("pts","Career points")}${lb("reb","Career rebounds")}${lb("ast","Career assists")}${lb("tpm","Career threes")}</div>
    <p class="muted" style="font-size:12.5px">Career totals count from the start of your dynasty, plus the program's legends. Current players are highlighted.</p></div>
  <div class="panel" data-c="blue"><h3>Single-game records</h3>${rec(R.single.pts,"Points")}${rec(R.single.reb,"Rebounds")}${rec(R.single.ast,"Assists")}${rec(R.single.tpm,"Threes")}${rec(R.single.blk,"Blocks")}${rec(R.single.stl,"Steals")}</div>
  <div class="panel" data-c="blue"><h3>Single-season records</h3>${rec(R.season.pts,"Points")}${rec(R.season.ppg,"Points per game")}${rec(R.season.reb,"Rebounds")}${rec(R.season.ast,"Assists")}${rec(R.season.tpm,"Threes")}</div>
  <div class="panel" data-c="amber"><h3>💯 1,000-point club · ${R.club.length} members</h3><div class="rb-club">${R.club.map(x=>`<span class="${x.pid&&PL[x.pid]?"me":""}">${esc(x.n)} <b class="num">${x.pts}</b>${x.season?` <span class="sub">${x.season}</span>`:""}</span>`).join("")}</div></div>
  <div class="panel"><h3>Team records</h3>${rec(R.wins,"Most wins in a season")}
    <div class="rb-r"><span>NCAA titles (your era)</span><b class="num">${H.filter(h=>h.champ===S.user).length}</b></div><div class="rb-r"><span>Final Fours (your era)</span><b class="num">${H.filter(h=>/Final Four|title game|Champion/i.test(h.result||"")).length}</b></div>
    <div class="rb-r"><span>Conference titles (your era)</span><b class="num">${H.filter(h=>h.confChamp||h.regChamp).length}</b></div><div class="rb-r"><span>NIT/CBI titles (your era)</span><b class="num">${H.filter(h=>h.pt&&/Champions/.test(h.pt)).length}</b></div></div>`;
}

// ---------- Awards ----------
function awScore(p){const s=p.s,g=Math.max(1,s.g);return (s.pts+.8*(s.orb+s.drb)+.9*s.ast+1.2*s.stl+1.1*s.blk-.8*s.to)/g+p.ovr*.08}
function teamStarters(t){return t.roster.slice().sort((a,b)=>(b.s.min||0)-(a.s.min||0)).slice(0,5)}
function coachWho(id){return id===S.user?`Coach ${S.coach.name||T(id).abbr} (you)`:`Coach ${coachOf(T(id)).n}`}
function overPerf(id){const exp=S.pre&&S.pre.exp?S.pre.exp[id]:null,w=record(id).w;return exp!=null?w-exp:w-15}
function confAwards(){
  if(!G25())return;const A={season:S.season,conf:{},nat:null};
  for(let c=0;c<CONFS.length;c++){const ts=S.teams.filter(t=>t.conf===c);if(ts.length<2)continue;const gp=Math.max(1,...ts.map(t=>gamesPlayed(t.id)));
    const pl=ts.flatMap(t=>t.roster.filter(p=>p.s.g>=gp*.5).map(p=>({p,t,sc:awScore(p)+confRec(t.id).w*.25}))).sort((a,b)=>b.sc-a.sc);if(!pl.length)continue;
    const fr=pl.find(x=>(x.p.yr||0)===0),six=pl.find(x=>!teamStarters(x.t).includes(x.p)),coy=ts.slice().sort((a,b)=>(overPerf(b.id)+confRec(b.id).w*.3)-(overPerf(a.id)+confRec(a.id).w*.3))[0];
    A.conf[c]={first:pl.slice(0,5).map(x=>x.p.id),second:pl.slice(5,10).map(x=>x.p.id),poy:pl[0].p.id,foy:fr?fr.p.id:null,six:six?six.p.id:null,coy:coy.id};
    const C=CONFS[c];award(pl[0].p.id,`${S.season} ${C} Player of the Year`);pl.slice(0,5).forEach(x=>award(x.p.id,`${S.season} First-team All-${C}`));pl.slice(5,10).forEach(x=>award(x.p.id,`${S.season} Second-team All-${C}`));
    if(fr)award(fr.p.id,`${S.season} ${C} Freshman of the Year`);if(six)award(six.p.id,`${S.season} ${C} Sixth Man of the Year`);
    if(coy.id===S.user){S.coachAw=(S.coachAw||[]).concat({season:S.season,t:`${C} Coach of the Year`});gtoast("🏅","Coach of the Year",`${C} Coach of the Year`,"#ffd34d");news(`🏅 You were named ${C} Coach of the Year!`);if(typeof addXP==="function")addXP(250)}
    const mine=ts.find(t=>t.id===S.user);if(mine){const my=[...A.conf[c].first,...A.conf[c].second].filter(id=>T(S.user).roster.some(p=>p.id===id));if(my.length)news(`🏅 All-${C}: ${my.map(id=>PL[id].n).join(", ")}.`)}}
  S.aw25=A;
}
function natAwards(){
  if(!G25()||!S.aw25||S.aw25.season!==S.season)return;const all=S.teams.flatMap(t=>t.roster.map(p=>({p,t})));
  const six=all.filter(x=>x.p.s.g>=15&&!teamStarters(x.t).includes(x.p)).sort((a,b)=>awScore(b.p)-awScore(a.p))[0];
  const coy=S.teams.slice().sort((a,b)=>(overPerf(b.id)+ncaaWins(b.id)*2+(S.ncaa&&S.ncaa.champ===b.id?4:0))-(overPerf(a.id)+ncaaWins(a.id)*2+(S.ncaa&&S.ncaa.champ===a.id?4:0)))[0];
  S.aw25.nat={six:six?six.p.id:null,coy:coy.id};if(six)award(six.p.id,`${S.season} National Sixth Man of the Year`);
  if(coy.id===S.user){S.coachAw=(S.coachAw||[]).concat({season:S.season,t:"National Coach of the Year"});gtoast("🏆","National Coach of the Year","That's you","#ffd34d");news("🏆 You are the National Coach of the Year!");if(typeof addXP==="function")addXP(500)}
  else news(`🏆 ${coachWho(coy.id)} of ${T(coy.id).name} is the National Coach of the Year.`);
}
function awardsHTML(){
  const A=S.aw25;if(!G25()||!A||A.season!==S.season)return `<div class="panel" data-c="amber"><h3>🏅 Awards</h3><p class="muted">All-Conference teams, Freshman and Sixth Man of the Year and Coach of the Year are announced when the regular season ends. National Coach of the Year comes after the Final Four.</p>${(S.coachAw||[]).length?`<p>Your coaching awards: ${S.coachAw.map(x=>`${x.season} ${esc(x.t)}`).join(" · ")}</p>`:""}</div>`;
  const c=S.awConf!=null&&A.conf[S.awConf]?S.awConf:T(S.user).conf,C=A.conf[c];const pn=id=>id!=null&&PL[id]?`${plink(id,PL[id].n)} <span class="sub">${esc(T(ptTeam(id)?ptTeam(id).id:S.user).abbr)}</span>`:"–";
  const opts=Object.keys(A.conf).map(Number);
  return `<div class="panel" data-c="amber"><h3>🏅 ${seasonLabel(S.season)} awards</h3>
    ${A.nat?`<p><b>National Coach of the Year:</b> ${esc(coachWho(A.nat.coy))}, ${esc(T(A.nat.coy).name)} · <b>National Sixth Man:</b> ${pn(A.nat.six)}</p>`:""}
    <div class="cfilt">${opts.map(i=>`<button class="uchip ${i===c?"on":""}" data-act="awConf" data-k="${i}">${esc(CONFS[i])}</button>`).join("")}</div>
    ${C?`<p><b>Player of the Year:</b> ${pn(C.poy)} · <b>Freshman of the Year:</b> ${pn(C.foy)} · <b>Sixth Man:</b> ${pn(C.six)} · <b>Coach of the Year:</b> ${esc(coachWho(C.coy))}, ${esc(T(C.coy).abbr)}</p>
    <div class="aw-g"><div><b class="sub">First team All-${esc(CONFS[c])}</b>${C.first.map(id=>`<div>${pn(id)}</div>`).join("")}</div><div><b class="sub">Second team</b>${C.second.map(id=>`<div>${pn(id)}</div>`).join("")}</div></div>`:""}
    ${(S.coachAw||[]).length?`<p>Your coaching awards: ${S.coachAw.map(x=>`${x.season} ${esc(x.t)}`).join(" · ")}</p>`:""}</div>`;
}

// ---------- Draft stock tracker ----------
function dsScore(p){const s=p.s,g=Math.max(1,s.g),pot=p.pot!=null?p.pot:p.ovr;return p.ovr+(pot-p.ovr)*.35+[3,1.5,0,-2][Math.min(3,p.yr||0)]+(s.g?(s.pts/g-10)*.25:0)+(p.dsB||0)}
function mockUpdate(){
  if(!G25())return;const all=[];for(const t of S.teams)for(const p of t.roster)if(p.ovr>=72&&!p.grad)all.push(p);
  all.sort((a,b)=>dsScore(b)-dsScore(a));const prev=S.mock&&S.mock.season===S.season?S.mock.rank:{},rank={};all.slice(0,60).forEach((p,i)=>rank[p.id]=i+1);
  S.mock={season:S.season,rank,prev,list:all.slice(0,60).map(p=>p.id)};for(const p of all)if(p.dsB)p.dsB*=.85;
}
const projPick=p=>S.mock&&S.mock.season===S.season?S.mock.rank[p.id]||null:null;
function scoutLine(gm){
  if(!G25()||!gm||!S.mock)return "";const ps=[gm.h,gm.a].flatMap(id=>T(id).roster).filter(p=>{const r=projPick(p);return r&&r<=30}).sort((a,b)=>projPick(a)-projPick(b));if(!ps.length)return "";
  const n=Math.min(30,6+ps.length*5+(projPick(ps[0])<=5?8:0));return `<div class="fat-l"><span class="tag">🔭 NBA scouts: ${n} teams here to watch ${esc(ps[0].n)} (proj. No. ${projPick(ps[0])})${ps[1]?` and ${esc(ps[1].n)}`:""}</span></div>`;
}
function mockHTML(){
  if(!G25()||!S.mock||S.mock.season!==S.season)return "";const M=S.mock,me=T(S.user),mine=me.roster.filter(p=>projPick(p)).sort((a,b)=>projPick(a)-projPick(b));
  const row=(id,i)=>{const p=PL[id];if(!p)return "";const t=ptTeam(id),pr=M.prev[id],mv=pr?pr-(i+1):0;return `<tr class="${t&&t.id===S.user?"me":""}"><td class="n">${i+1}</td><td>${plink(id,p.n)} <span class="sub">${p.pos} · ${esc(t?t.abbr:"")} · ${clsLabel(p)}</span></td><td class="n">${mv>0?`<span class="good">▲${mv}</span>`:mv<0?`<span class="bad">▼${-mv}</span>`:pr?"–":'<span class="sub">new</span>'}</td></tr>`};
  return `<div class="panel" data-c="blue"><h3>🔭 Mock draft</h3>${mine.length?`<p><b>Your prospects:</b> ${mine.map(p=>`${esc(p.n)} (No. ${projPick(p)})`).join(" · ")}</p>`:'<p class="muted">None of your players project in the top 60 right now.</p>'}
    <div class="tw"><table class="tbl"><tbody>${M.list.slice(0,30).map(row).join("")}</tbody></table></div><p class="muted" style="font-size:12.5px">Updated every week. Ratings, potential, age and production all count, and big games move players up the board.</p></div>`;
}

// ---------- Deeper stats ----------
function zoneAdd(g,sh,type,made){if(!g.zn)g.zn={};const z=g.zn[sh.id]||(g.zn[sh.id]=[0,0,0,0,0,0]),i=type==="rim"?0:type==="mid"?2:4;z[i+1]++;if(made)z[i]++}
function statsAfter(g){
  if(!G25())return;const H=g.home,A=g.away,res=g.score[H]>g.score[A];
  for(const [id,o,site] of [[H,A,g.neutral?"n":"h"],[A,H,g.neutral?"n":"a"]]){const won=id===H?res:!res,ranked=rankOf(o)<=25,mine=id===S.user;
    for(const p of T(id).roster){const b=g.box[p.id];if(!b||!b.min)continue;
      const sp=p.sp||(p.sp={h:[0,0,0,0,0,0],a:[0,0,0,0,0,0],r:[0,0,0,0,0,0]}),line=[1,b.pts,(b.orb||0)+(b.drb||0),b.ast,b.fgm,b.fga];
      const add=k=>{for(let i=0;i<6;i++)sp[k][i]+=line[i]};add(site==="h"?"h":"a");if(ranked)add("r");
      let z=g.zn&&g.zn[p.id];if(!z){const two=b.fga-b.tpa,twoM=b.fgm-b.tpm,rimA=Math.round(two*.55),rimM=Math.min(twoM,Math.round(rimA*.6));z=[rimM,rimA,twoM-rimM,two-rimA,b.tpm,b.tpa]}
      const zz=p.zn||(p.zn=[0,0,0,0,0,0]);for(let i=0;i<6;i++)zz[i]+=z[i];
      const gl=p.gl||(p.gl=[]);gl.push(mine?[o,site,won?1:0,Math.round(b.min/60),b.pts,(b.orb||0)+(b.drb||0),b.ast,b.fgm,b.fga,b.tpm,b.tpa,id===H?g.score[H]:g.score[A],id===H?g.score[A]:g.score[H]]:[o,site,won?1:0,Math.round(b.min/60),b.pts,(b.orb||0)+(b.drb||0),b.ast]);
      if(!mine&&gl.length>5)gl.shift();
      if(mine&&g.shots){const sd=p.sd||(p.sd=[]);for(const s of g.shots)if(s[4]===p.id)sd.push([Math.round(s[0]),Math.round(s[1]),s[2]?1:0]);if(sd.length>400)sd.splice(0,sd.length-400)}}}
}
function statsReset(){for(const t of S.teams)for(const p of t.roster){delete p.sp;delete p.zn;delete p.gl;delete p.sd}}
function shotChartSVG(p){
  const z=p.zn||[0,0,0,0,0,0],pc=(m,a)=>a?Math.round(m/a*100):null,col=v=>v==null?"#8a94a6":v>=55?"#16a34a":v>=45?"#65a30d":v>=38?"#ca8a04":v>=30?"#ea580c":"#dc2626";
  const rim=pc(z[0],z[1]),mid=pc(z[2],z[3]),thr=pc(z[4],z[5]),dots=(p.sd||[]).map(([x,y,m])=>{const X=x>470?940-x:x;return `<circle cx="${X}" cy="${y}" r="5" fill="${m?"#16a34a":"none"}" stroke="${m?"#fff":"#dc2626"}" stroke-width="2" opacity=".8"/>`}).join("");
  return `<svg class="shotc" viewBox="0 0 470 500" role="img" aria-label="Shot chart by zone"><rect width="470" height="500" fill="#e9d3ad"/>
    <path d="M0 33.5 H99 A221.5 221.5 0 0 1 99 466.5 H0Z" fill="${col(mid)}" opacity=".45"/><rect x="0" y="33.5" width="470" height="0" />
    <path d="M0 0 H470 V500 H0 V466.5 H99 A221.5 221.5 0 0 0 99 33.5 H0Z" fill="${col(thr)}" opacity=".45"/>
    <rect x="0" y="190" width="190" height="120" fill="${col(rim)}" opacity=".55"/>
    <g fill="none" stroke="#fff" stroke-width="3"><path d="M0 33.5 H99 A221.5 221.5 0 0 1 99 466.5 H0"/><rect x="0" y="190" width="190" height="120"/><circle cx="52.5" cy="250" r="8" stroke="#ff7a1a"/></g>${dots}
    <g font-family="Barlow Condensed,sans-serif" font-weight="800" font-size="26" fill="#111" text-anchor="middle"><text x="95" y="258">${rim??"–"}${rim!=null?"%":""}</text><text x="285" y="258">${mid??"–"}${mid!=null?"%":""}</text><text x="380" y="80">${thr??"–"}${thr!=null?"%":""}</text></g>
    <g font-family="Barlow,sans-serif" font-size="14" fill="#333" text-anchor="middle"><text x="95" y="282">rim ${z[0]}/${z[1]}</text><text x="285" y="282">mid ${z[2]}/${z[3]}</text><text x="380" y="104">3PT ${z[4]}/${z[5]}</text></g></svg>`;
}
function deepStatsHTML(p){
  if(!G25()||!p)return "";const sp=p.sp,mine=T(S.user).roster.includes(p),gl=(p.gl||[]).slice().reverse();
  const srow=(l,a)=>a&&a[0]?`<tr><td>${l}</td><td class="n">${a[0]}</td><td class="n">${f1(a[1]/a[0])}</td><td class="n">${f1(a[2]/a[0])}</td><td class="n">${f1(a[3]/a[0])}</td><td class="n">${a[5]?Math.round(a[4]/a[5]*100)+"%":"–"}</td></tr>`:`<tr><td>${l}</td><td class="n" colspan="5"><span class="sub">No games</span></td></tr>`;
  return `<div class="panel" data-c="blue"><h3>🎯 Shot chart</h3>${p.zn?shotChartSVG(p):'<p class="muted">No shots yet this season.</p>'}<p class="muted" style="font-size:12.5px">Zones are colored by field-goal percentage.${mine?" Dots are his tracked shots from games you watched.":""}</p></div>
    <div class="panel"><h3>Splits</h3><div class="tw"><table class="tbl"><thead><tr><th></th><th class="n">G</th><th class="n">PTS</th><th class="n">REB</th><th class="n">AST</th><th class="n">FG%</th></tr></thead><tbody>${srow("Home",sp&&sp.h)}${srow("Road & neutral",sp&&sp.a)}${srow("vs ranked teams",sp&&sp.r)}</tbody></table></div></div>
    <div class="panel"><h3>Game log${mine?"":" · last 5"}</h3>${gl.length?`<div class="tw"><table class="tbl"><thead><tr><th>Opp</th><th class="n">Result</th><th class="n">MIN</th><th class="n">PTS</th><th class="n">REB</th><th class="n">AST</th>${mine?'<th class="n">FG</th><th class="n">3PT</th>':""}</tr></thead><tbody>${gl.map(l=>`<tr><td>${l[1]==="a"?"at ":l[1]==="n"?"vs ":""}${esc(T(l[0]).abbr)}</td><td class="n ${l[2]?"good":"bad"}">${l[2]?"W":"L"}${mine?` ${l[11]}-${l[12]}`:""}</td><td class="n">${l[3]}</td><td class="n"><b>${l[4]}</b></td><td class="n">${l[5]}</td><td class="n">${l[6]}</td>${mine?`<td class="n">${l[7]}-${l[8]}</td><td class="n">${l[9]}-${l[10]}</td>`:""}</tr>`).join("")}</tbody></table></div>`:'<p class="muted">No games yet.</p>'}</div>`;
}
function teamExplorerHTML(){
  if(!G25())return "";const id=S.tx!=null&&T(S.tx)?S.tx:S.user,t=T(id),R=(S.results||[]).filter(g=>g.h===id||g.a===id);
  const sp={h:[0,0,0,0],a:[0,0,0,0],n:[0,0,0,0],r:[0,0,0,0]};for(const g of R){const me=g.h===id?g.hs:g.as,th=g.h===id?g.as:g.hs,o=g.h===id?g.a:g.h,k=g.neutral?"n":g.h===id?"h":"a";const add=s=>{s[0]+=me>th?1:0;s[1]+=me>th?0:1;s[2]+=me;s[3]+=th};add(sp[k]);if(rankOf(o)<=25)add(sp.r)}
  const sr=(l,s)=>`<tr><td>${l}</td><td class="n">${s[0]}-${s[1]}</td><td class="n">${s[0]+s[1]?f1(s[2]/(s[0]+s[1])):"–"}</td><td class="n">${s[0]+s[1]?f1(s[3]/(s[0]+s[1])):"–"}</td></tr>`;
  const conf=S.teams.filter(x=>x.conf===t.conf).sort((a,b)=>a.name.localeCompare(b.name));
  return `<div class="panel" data-c="blue"><h3>📊 Team stats & game logs</h3><div class="cfilt">${[S.user,...conf.map(x=>x.id).filter(x=>x!==S.user)].map(x=>`<button class="uchip ${x===id?"on":""}" data-act="txSet" data-k="${x}">${esc(T(x).abbr)}</button>`).join("")}<button class="uchip" data-act="txSet" data-k="${rankIds()[0]}">No. 1 ${esc(T(rankIds()[0]).abbr)}</button></div>
    <p class="muted" style="font-size:12.5px">Showing ${esc(t.name)}. Use the chips to switch teams (your conference plus No. 1), or tap any team's player to see his stats.</p>
    <div class="tw"><table class="tbl"><thead><tr><th>Split</th><th class="n">W-L</th><th class="n">PPG</th><th class="n">Opp PPG</th></tr></thead><tbody>${sr("Home",sp.h)}${sr("Road",sp.a)}${sr("Neutral",sp.n)}${sr("vs current Top 25",sp.r)}</tbody></table></div>
    <div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">G</th><th class="n">PPG</th><th class="n">RPG</th><th class="n">APG</th></tr></thead><tbody>${t.roster.filter(p=>p.s.g).sort((a,b)=>b.s.pts/b.s.g-a.s.pts/a.s.g).map(p=>{const x=perGame(p);return `<tr><td>${plink(p.id,p.n)}</td><td class="n">${p.s.g}</td><td class="n">${f1(x.ppg)}</td><td class="n">${f1(x.rpg)}</td><td class="n">${f1(x.apg)}</td></tr>`}).join("")}</tbody></table></div>
    <details class="gh-goals"><summary>Full game log (${R.length} games)</summary><div class="tw"><table class="tbl"><tbody>${R.slice().reverse().map(g=>{const o=g.h===id?g.a:g.h,me=g.h===id?g.hs:g.as,th=g.h===id?g.as:g.hs;return `<tr><td>${g.neutral?"vs":g.h===id?"vs":"at"} ${esc(T(o).name)}</td><td class="sub">${esc(g.label||"")}</td><td class="n ${me>th?"good":"bad"}">${me>th?"W":"L"} ${me}-${th}</td></tr>`}).join("")}</tbody></table></div></details></div>`;
}

function patch28(){
  const cg0=currentGames;currentGames=function(){const g=cg0();try{if(G25()&&S.phase==="ncaa")return g.concat(ptGames())}catch(e){}return g};
  const ap0=advancePhase;advancePhase=function(games){if(S.phase==="ncaa"&&games.some(g=>g.pt)){try{ptAdvance(games)}catch(e){}return ap0(games.filter(g=>!g.pt))}return ap0(games)};
  const ss0=setupSelection;setupSelection=function(){ss0();try{ptSetup()}catch(e){}};
  const ct0=setupCT;setupCT=function(){ct0();try{confAwards()}catch(e){}};
  const as0=awardSeason;awardSeason=function(){as0();try{natAwards()}catch(e){}};
  const bo5=beginOffseason;beginOffseason=function(){try{recSeason()}catch(e){}bo5();try{const h=S.history.at(-1),r=ptResult();if(h&&r&&h.season===S.season){h.pt=r;h.result+=` · ${r}`}}catch(e){}};
  const ss2=startSeason;startSeason=function(y){ss2(y);try{if(G25()){statsReset();mockUpdate()}}catch(e){}};
  const pr5=playRound;playRound=function(r){const x=pr5(r);try{if(G25()){recGame();if(S.phase==="regular"&&S.day%3===0||S.phase!=="regular")mockUpdate()}}catch(e){}return x};
  const fg1=finalizeGame;finalizeGame=function(g){const r=fg1(g);try{if(G25()){statsAfter(g);for(const id of [g.home,g.away])for(const p of T(id).roster){const b=g.box[p.id];if(b&&(b.pts>=28||gameScore(b)>=24))p.dsB=Math.min(4,(p.dsB||0)+1.5)}}}catch(e){}return r};
  const tl0=tabLeaders;tabLeaders=function(){return awardsHTML()+mockHTML()+teamExplorerHTML()+tl0()};
  const tb0=tabBracket;tabBracket=function(){return tb0()+ptHTML()};
  const rp2=renderPlayer;renderPlayer=function(){rp2();try{const f=findPlayer(S.pv);if(!f||!f.live)return;const pr=projPick(f.p);const el=app.querySelector&&app.querySelector(".phead");
    if(el&&el.insertAdjacentHTML){const sc=app.querySelectorAll(".phead~.panel");const anchor=sc.length?sc[0]:el;anchor.insertAdjacentHTML("afterend",(pr?`<div class="panel"><p>🔭 <b>Draft stock:</b> projected No. ${pr} in the mock draft.</p></div>`:"")+deepStatsHTML(f.p))}}catch(e){}};
  const nc2=nextCard;nextCard=function(){const h=nc2();try{const s=scoutLine(userGame());if(s&&h.includes('<div class="gd-chips">'))return h.replace('<div class="gd-chips">',s+'<div class="gd-chips">');return h+s}catch(e){return h}};
  Object.assign(ACT,{awConf(d){S.awConf=+d.k},txSet(d){S.tx=+d.k}});
}
