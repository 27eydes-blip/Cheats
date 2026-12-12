// ===================== BIG-GAME BROADCASTS: PREVIEW SHOW & POSTGAME RECAP =====================
// Before a big game (rivalry, ranked opponent, Senior Night, conference or NCAA tournament, event finals)
// Sim opens a pregame show: the TV crew, storylines, the matchup to watch, the student section and the keys.
// After any game the final score sheet adds a broadcast recap: the moment of the night, the game flow chart,
// headlines, and special events like court storms and Senior Night send-offs.

const ANN43=[["Dan Ruffin","Jay Bilas-Kerr"],["Mike Tierney","Seth Harlow"],["Kevin Brandt","Debbie Antonelli-Shaw"],["Bob Wenzel","LaPhonso Ellis-Grant"],["Rich Waltz","Fran Fraschilla-Moore"],["Brian Anders","Doris Burke-Hall"]];
const TV43={"ACC":"ACC Network","Big Ten":"Big Ten Network","SEC":"SEC Network","Big 12":"ESPN2","Big East":"FS1","Pac-12":"Pac-12 Network","WCC":"ESPN2","Mountain West":"CBS Sports Network","American":"ESPNU","Atlantic 10":"CBS Sports Network"};
const THEMES43=[["White-out","Everybody in white. It looks like a snow globe in here."],["Blackout","Head-to-toe black. Lights low for intros."],["Stripe the stands","Alternating sections in your two colors."],["Pajama jam","Students rolled out of bed for this one."],["Beach night","Hawaiian shirts and leis in the student section."],["Throwback night","Retro jerseys from the '90s everywhere you look."],["Big heads","Giant cutouts of your players' faces behind the basket."]];
const hsh43=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))|0;return Math.abs(h)};
function gkey43(g){return `${S.season}-${S.phase}-${S.day}-${g.h}-${g.a}`}
function bigWhy43(g){
  if(!g||!G25())return null;const u=S.user,o=g.h===u?g.a:g.h,ro=rankOf(o),ru=rankOf(u),riv=rivalryOf(g.h,g.a),lab=g.label||"";
  if(S.phase==="ncaa")return "ncaa";if(S.phase==="ctourn")return "ctourn";if(riv)return "rivalry";
  try{if(isSeniorNight(g))return "senior"}catch(e){}
  if(/final|championship/i.test(lab))return "final";if(ro<=25||(ru<=10&&ro<=60))return "ranked";return null;
}
function tStats43(id){const r=T(id).roster;const s=k=>r.reduce((a,p)=>a+(p.s&&p.s[k]||0),0);const gp=Math.max(1,gamesPlayed(id));
  const pts=s("pts"),tpa=s("tpa"),fga=s("fga");return {ppg:pts/gp,rpg:(s("orb")+s("drb"))/gp,tpp:tpa?s("tpm")/tpa:0,tpr:fga?tpa/fga:0,to:s("to")/gp,fg:fga?s("fgm")/fga:0,gp:gamesPlayed(id)}}
function oppPPG43(id){let a=0,n=0;for(const g of S.results){if(g.h===id){a+=g.as;n++}else if(g.a===id){a+=g.hs;n++}}return n?a/n:0}
function streak43(id){let n=0,w=null;for(let i=S.results.length-1;i>=0;i--){const g=S.results[i];if(g.h!==id&&g.a!==id)continue;const won=(g.h===id?g.hs>g.as:g.as>g.hs);if(w===null)w=won;if(won!==w)break;n++}return w==null?0:w?n:-n}
function topScorer43(id){return T(id).roster.filter(p=>!p.inj&&p.s&&p.s.g).sort((a,b)=>b.s.pts/b.s.g-a.s.pts/a.s.g)[0]||starters(T(id))[0]}

function previewHTML43(){
  const P=S.pg43;if(!P||!P.open)return "";const g=userGame();if(!g||gkey43(g)!==P.k){return ""}
  const u=S.user,o=g.h===u?g.a:g.h,me=T(u),op=T(o),why=P.why,ru=rankOf(u),ro=rankOf(o),h=hsh43(P.k);
  const net=why==="ncaa"?(S.ncaa&&S.ncaa.games&&S.ncaa.games.findIndex(r=>r&&r.length)>=4?"CBS":"TBS"):why==="ctourn"?"ESPN":(ro<=10||why==="rivalry")?"ESPN":TV43[CONFS[T(g.h).conf]]||TV43[CONFS[me.conf]]||"ESPN+";
  const [pbp,ana]=ANN43[h%ANN43.length],th=THEMES43[(h>>3)%THEMES43.length],home=g.h===u&&!g.neutral;
  const rk=(id,r)=>r<=25?`<small>No. ${r}</small> `:"";
  const A=tStats43(u),B=tStats43(o),sm=streak43(u),so=streak43(o);
  const st=[];
  if(why==="rivalry")st.push(`🔥 ${rivalryOf(g.h,g.a)}. Throw out the records.`);
  if(why==="senior"){const sn=seniorsOf(me);st.push(`🎓 Senior Night. ${sn.length?sn.map(p=>p.n).join(", ")+" play their last home game.":"The building will be emotional."}`)}
  if(why==="ncaa")st.push(`🏀 NCAA Tournament. Lose and the season is over.`);
  if(why==="ctourn")st.push(`🏆 Conference tournament. Win and you keep playing.`);
  if(ru<=25&&ro<=25)st.push(`📊 A top-25 showdown: No. ${ru} vs No. ${ro}.`);else if(ro<=10)st.push(`📺 A shot at No. ${ro}. Beat them and the voters will notice.`);
  const prev=S.results.filter(r=>(r.h===u&&r.a===o)||(r.h===o&&r.a===u)).pop();
  if(prev){const w=(prev.h===u?prev.hs>prev.as:prev.as>prev.hs);st.push(`🔁 Rematch. ${w?"You won":"They won"} the first one, ${Math.max(prev.hs,prev.as)}-${Math.min(prev.hs,prev.as)}.`)}
  if(Math.abs(sm)>=3)st.push(sm>0?`📈 ${me.name} have won ${sm} straight.`:`📉 ${me.name} have dropped ${-sm} in a row.`);
  if(Math.abs(so)>=3)st.push(so>0?`⚠️ ${op.name} come in on a ${so}-game win streak.`:`👀 ${op.name} have lost ${-so} straight.`);
  const ps=topScorer43(u),po=topScorer43(o);
  if(ps&&po&&ps.s&&ps.s.g&&po.s&&po.s.g)st.push(`⭐ ${ps.n} (${(ps.s.pts/ps.s.g).toFixed(1)} ppg) vs ${po.n} (${(po.s.pts/po.s.g).toFixed(1)} ppg).`);
  const keys=[];
  if(B.tpr>.4)keys.push(`Run ${op.abbr} off the three-point line. They take ${Math.round(B.tpr*100)}% of their shots from deep.`);
  if(A.rpg>B.rpg+3)keys.push(`Own the glass. You outrebound teams by a wide margin.`);else if(B.rpg>A.rpg+3)keys.push(`Box out. ${op.abbr} crash the offensive boards.`);
  if(B.to>14)keys.push(`Pressure the ball. ${op.abbr} turn it over ${B.to.toFixed(1)} times a game.`);
  if(A.to>14)keys.push(`Take care of the ball. Turnovers have hurt you.`);
  if(home)keys.push(`Feed off the crowd early. Home teams win about two-thirds of the time in college hoops.`);else if(!g.neutral)keys.push(`Weather the first five minutes on the road and quiet the building.`);
  const wp=Math.round(winProb(g.h,g.a,g.neutral)*100),myWp=g.h===u?wp:100-wp;
  const tale=[["Record",recStr(u),recStr(o)],["AP rank",ru<=25?`#${ru}`:"NR",ro<=25?`#${ro}`:"NR"],["NET",`#${netOf(u)}`,`#${netOf(o)}`],["Points",A.gp?A.ppg.toFixed(1):"–",B.gp?B.ppg.toFixed(1):"–"],["Allowed",A.gp?oppPPG43(u).toFixed(1):"–",B.gp?oppPPG43(o).toFixed(1):"–"],["3PT%",A.gp?(A.tpp*100).toFixed(1):"–",B.gp?(B.tpp*100).toFixed(1):"–"]];
  const mt=(p,t)=>p?`<div class="mt43-p">${faceSVG(p.n,t,64,{no:p.no,origin:originOf(p)})}<b>${esc(p.n)}</b><span class="sub">${p.pos} · ${esc(t.abbr)}${p.s&&p.s.g?` · ${(p.s.pts/p.s.g).toFixed(1)} ppg`:""}</span></div>`:"";
  return `<div class="pg43" role="dialog" aria-label="Pregame show"><div class="pg43-in panel">
    <div class="pg43-net"><span class="pg43-live">LIVE</span> ${esc(net)} · ${esc(g.label||"")}${home?` · ${esc(me.arena||"")}`:""}</div>
    <div class="pg43-mu">${[g.a,g.h].map(id=>{const t=T(id);return `<div style="--tc:${t.c1}">${logo(t)}<b>${rk(id,rankOf(id))}${esc(t.name)}</b><span class="sub">${recStr(id)}${id===u?" · You":""}</span></div>`}).join(`<span class="pg43-vs">${g.neutral?"vs":"at"}</span>`)}</div>
    <p class="pg43-crew">🎙️ ${esc(pbp)} and ${esc(ana)} on the call.</p>
    <div class="pg43-s"><span class="eyebrow">Storylines</span>${st.slice(0,4).map(x=>`<div>${esc(x)}</div>`).join("")}</div>
    <div class="pg43-s"><span class="eyebrow">Matchup to watch</span><div class="mt43">${mt(ps,me)}<span class="mt43-v">VS</span>${mt(po,op)}</div></div>
    <div class="pg43-s"><span class="eyebrow">Tale of the tape</span><table class="tbl pg43-t"><thead><tr><th class="n">${esc(me.abbr)}</th><th></th><th class="n">${esc(op.abbr)}</th></tr></thead><tbody>${tale.map(([l,a,b])=>`<tr><td class="n">${a}</td><td class="sub" style="text-align:center">${l}</td><td class="n">${b}</td></tr>`).join("")}</tbody></table></div>
    ${home?`<div class="pg43-s"><span class="eyebrow">Student section</span><div><b>${esc(th[0])}.</b> ${esc(th[1])}</div></div>`:""}
    <div class="pg43-s"><span class="eyebrow">Keys to the game</span>${keys.slice(0,3).map(x=>`<div>🔑 ${esc(x)}</div>`).join("")}</div>
    <div class="pg43-wp"><span>Line: <b>${esc(lineFor(g.h,g.a,g.neutral))}</b></span><span>Your win chance: <b>${myWp}%</b></span></div>
    <div class="row pg43-act"><button class="linkbtn" data-act="pg43off">Don't show previews</button><button class="btn big" data-act="pg43go">🏀 Tip it off</button></div>
  </div></div>`;
}

// ---------- Postgame recap ----------
function flowSVG43(L,u){
  const F=(L.flow||[]).filter(x=>x&&x.length===2);if(F.length<4)return "";const sgn=L.home===u?1:-1,end=Math.max(2400,F[F.length-1][0]);
  const mx=Math.max(8,...F.map(x=>Math.abs(x[1])));const W=300,H=70,X=t=>(t/end*W).toFixed(1),Y=v=>(H/2-v*sgn/mx*(H/2-4)).toFixed(1);
  const pts=[[0,0],...F].map(([t,v])=>`${X(t)},${Y(v)}`).join(" ");
  return `<div class="fl43"><span class="eyebrow">Game flow</span><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Score margin over the game"><rect x="0" y="0" width="${W}" height="${H/2}" fill="${T(u).c1}" opacity=".08"/><line x1="0" x2="${W}" y1="${H/2}" y2="${H/2}" stroke="currentColor" stroke-opacity=".3" stroke-dasharray="3 3"/><line x1="${X(1200)}" x2="${X(1200)}" y1="0" y2="${H}" stroke="currentColor" stroke-opacity=".2"/><polyline points="${pts}" fill="none" stroke="${T(u).c1}" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg><div class="fl43-k"><span>${esc(T(u).abbr)} ahead ▲</span><span>Half</span><span>▼ ${esc(T(L.home===u?L.away:L.home).abbr)} ahead</span></div></div>`;
}
function recap43(L){
  const u=S.user,o=L.home===u?L.away:L.home,me=T(u),op=T(o),won=L.score[u]>L.score[o],mg=Math.abs(L.score[u]-L.score[o]),home=L.home===u&&!L.neutral;
  const res=S.results.slice().reverse().find(r=>(r.h===L.home&&r.a===L.away));const ro=res&&res.rk38?(res.h===u?res.rk38[1]:res.rk38[0]):rankOf(o),ru=res&&res.rk38?(res.h===u?res.rk38[0]:res.rk38[1]):rankOf(u);
  const ev=[];
  if(won&&home&&(ro<=10&&ru>ro+5||(ro<=25&&ru>25)))ev.push(["storm","🏃 COURT STORM!",`The students pour onto the floor after taking down No. ${ro} ${op.name}.`]);
  else if(won&&!home&&ro<=10&&ru>15)ev.push(["upset","🚨 Road upset",`${me.name} silence the building and knock off No. ${ro}.`]);
  if(won&&rivalryOf(L.home,L.away))ev.push(["riv","🏆 Bragging rights",`${me.name} win ${rivalryOf(L.home,L.away)}.`]);
  if(res&&res.type==="reg"&&S.seniorDay&&S.seniorDay.d===res.day&&home){const sn=seniorsOf(me);ev.push(["sen","🎓 Senior Night",won?`A win to send off ${sn.length?sn.map(p=>p.n.split(" ").pop()).join(", "):"the seniors"}. Hugs at center court.`:`Not the ending the seniors wanted. They still got a standing ovation.`])}
  const plays=(L.plays||[]).slice();const late=plays.filter(s=>/^(2H|OT|[0-9]OT)/.test(s)).slice(-6);const myNames=me.roster.map(p=>p.n);
  const pick=(late.slice().reverse().find(s=>myNames.some(n=>s.includes(n)))||late[late.length-1]||plays[plays.length-1]||"");
  const close=mg<=3,buzz=/0:0[0-5]/.test(pick)&&close;
  const su=me.roster.filter(p=>L.box[p.id]).sort((a,b)=>gameScore(L.box[b.id])-gameScore(L.box[a.id]))[0],sb=su?L.box[su.id]:null;
  const W=won?me:op,Lo=won?op:me,ws=Math.max(L.score[u],L.score[o]),ls=Math.min(L.score[u],L.score[o]);
  const verb=mg>=20?"rout":mg>=10?"beat":close?"edge":"top";
  const hl=[`${W.name} ${verb} ${Lo.name}, ${ws}-${ls}${L.ot?` in ${L.ot>1?L.ot+" overtimes":"overtime"}`:""}`];
  if(sb&&sb.pts>=20)hl.push(`${su.n} pours in ${Math.round(sb.pts)}${sb.orb+sb.drb>=10?` with ${Math.round(sb.orb+sb.drb)} boards`:""}${won?" to lead the way":" in a losing effort"}`);
  const today=S.results.filter(r=>res&&r.day===res.day&&r.type===res.type&&r!==res&&r.rk38);const up=today.map(r=>{const hw=r.hs>r.as,wr=hw?r.rk38[0]:r.rk38[1],lr=hw?r.rk38[1]:r.rk38[0];return {r,hw,wr,lr}}).filter(x=>x.lr<=15&&x.wr>x.lr+10).sort((a,b)=>a.lr-b.lr)[0];
  if(up){const w=T(up.hw?up.r.h:up.r.a),l=T(up.hw?up.r.a:up.r.h);hl.push(`Around the country: ${w.name} stun No. ${up.lr} ${l.name}`)}
  return `${ev.map(([c,t,d])=>`<div class="ev43 ${c}"><b>${t}</b><span>${esc(d)}</span></div>`).join("")}
    ${pick?`<div class="potg43"><span class="eyebrow">${buzz?"🔔 At the buzzer":"🎬 Moment of the game"}</span><div>${esc(pick)}</div></div>`:""}
    ${flowSVG43(L,u)}
    <div class="hl43"><span class="eyebrow">Headlines</span>${hl.map(x=>`<div>📰 ${esc(x)}</div>`).join("")}</div>`;
}

let TAP43=0;
function patch43(){
  const ng=newGame;newGame=function(gm,txt){if(!txt&&gm&&G25()&&(gm.h===S.user||gm.a===S.user))txt=true;return ng(gm,txt)};
  if(typeof document!=="undefined"&&document.addEventListener)document.addEventListener("click",e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-act="sim"],[data-act="simRound"]');if(b)TAP43=Date.now()},true);
  const wrapSim=k=>{const f=ACT[k];ACT[k]=function(d){
    try{if(G25()&&!S.pg43off&&!(d&&d.go43)&&Date.now()-TAP43<1500){const g=userGame(),why=bigWhy43(g);if(g&&why){const key=gkey43(g);if(!S.pg43||S.pg43.k!==key||!S.pg43.done){S.pg43={k:key,why,open:true,act:k,done:false};return}}}}catch(e){}
    return f.call(this,d)}};
  wrapSim("sim");wrapSim("simRound");
  Object.assign(ACT,{
    pg43go(){const P=S.pg43;if(!P)return;P.open=false;P.done=true;ACT[P.act]({go43:1})},
    pg43off(){S.pg43off=true;ACT.pg43go()},
    pg43on(){S.pg43off=!S.pg43off},
  });
  const fs=fsHTML39;fsHTML39=function(){const h=fs();if(!h)return h;try{const r=recap43(S.lastGame);const i=h.indexOf('<div class="fs39-stars">');if(i>0)return h.slice(0,i)+r+h.slice(i)}catch(e){}return h};
  const rh=renderHub;renderHub=function(){rh();try{if(G25()&&S.pg43&&S.pg43.open&&typeof app!=="undefined"&&app.insertAdjacentHTML){const x=previewHTML43();if(x)app.insertAdjacentHTML("beforeend",x);else S.pg43.open=false}}catch(e){}};
  const st=settingsHTML;settingsHTML=function(){const h=st();try{const a='<div class="dp-r"><span><b>Theme</b>';if(G25()&&h.includes(a))return h.replace(a,`<div class="dp-r"><span><b>Big-game previews</b><span class="sub"> · a pregame show before rivalry, ranked and tournament games</span></span><button class="uchip ${S.pg43off?"":"on"}" data-act="pg43on">${S.pg43off?"Off":"On"}</button></div>`+a)}catch(e){}return h};
}
