// ===================== FEAST WEEK BRACKETS, CONFERENCE CHALLENGES, LOCKER ROOM, LEGACY, FAN PULSE =====================
// Only in your own dynasty (never Head to Head or multiplayer). Uses Math.random so the game's seeded stream is untouched.
const r36=()=>Math.random(),rp36=a=>a[Math.floor(Math.random()*a.length)];
function gm36(ids,bad){const a=ids.slice().sort(()=>r36()-.5),out=[];while(a.length>1){const x=a.pop(),j=a.findIndex(y=>!bad(x,y));if(j<0)continue;out.push([x,a[j]]);a.splice(j,1)}return out}

// ---------- Feast Week: a real 8-team bracket for your event ----------
const FW_D=EVENT_DAYS;
// Real 8-team, three-day brackets: Maui, Atlantis, Players Era, Phil Knight Legacy, Charleston. The rest stay showcase games.
const FW_BR=[0,1,2,3,5];
const FW_RN=[["Quarterfinal","Quarterfinal","Quarterfinal","Quarterfinal"],["Semifinal","Semifinal","Consolation","Consolation"],["Championship","3rd place","5th place","7th place"]];
const fwOn=()=>G25()&&S.fw&&S.fw.season===S.season&&S.fw.team===S.user&&!!S.fw.f;
function fwBuild(){
  if(!G25()||S.phase!=="regular"||S.day>FW_D[0]||S.results.some(g=>g.day>=FW_D[0]))return;if(S.fw&&S.fw.season===S.season&&S.fw.team===S.user)return;
  const u=S.user,p4=myPair(FW_D[0]);S.fw={season:S.season,team:u};if(!p4||!p4[2])return;
  const k=p4[2]-1;if(!FW_BR.includes(k))return;const o=x=>ovr(T(x)),elite=k<4,good=x=>CONF_TIER[T(x).conf]<=1||o(x)>=74;let o4=p4[0]===u?p4[1]:p4[0];const field=[u];
  // Elite events invite strong programs; the others take whoever you scheduled.
  for(const d of FW_D){const p=myPair(d);if(p&&p[2]){const x=p[0]===u?p[1]:p[0];if(!field.includes(x)&&T(x).conf!==T(u).conf&&(!elite||good(x)))field.push(x)}}
  const used=new Set(field.map(x=>T(x).conf));
  let pool=S.teams.map(t=>t.id).filter(x=>!field.includes(x)&&T(x).conf!==T(u).conf);
  if(elite){const e=pool.filter(good);if(e.length>=8)pool=e}
  while(field.length<8&&pool.length){let c=pool.filter(x=>!used.has(T(x).conf));if(!c.length)c=pool;
    if(!elite){const near=c.filter(x=>Math.abs(o(x)-o(u))<=12);if(near.length&&r36()<.6)c=near}
    const x=rp36(c);field.push(x);used.add(T(x).conf);pool.splice(pool.indexOf(x),1)}
  if(field.length<8)return;
  if(!field.includes(o4))o4=field[1];field.splice(field.indexOf(o4),1);field.splice(1,0,o4);
  const rest=field.slice(2).sort((a,b)=>o(b)-o(a)),f=[u,o4,rest[2],rest[3],rest[0],rest[5],rest[1],rest[4]],fs=new Set(f);
  S.fw={season:S.season,team:u,ev:k,f,place:null};
  const played=new Set();S.schedule.forEach((day,d)=>{if(!FW_D.includes(d))for(const [h,a] of day)played.add(pairKey(h,a))});
  const lab=d=>{let e=(k+1+d)%9+1;if(e===k+1)e=e%9+1;return e};
  for(const d of FW_D){const day=S.schedule[d],orph=[];
    for(let i=day.length-1;i>=0;i--){const [h,a]=day[i];if(fs.has(h)||fs.has(a)){if(!fs.has(h))orph.push(h);if(!fs.has(a))orph.push(a);day.splice(i,1)}}
    for(const p of day)if(p[2]===k+1)p[2]=lab(d);
    const pr=gm36(orph,(x,y)=>T(x).conf===T(y).conf||played.has(pairKey(x,y)));const left=orph.filter(x=>!pr.some(p=>p.includes(x)));
    if(left.length>1)gm36(left,(x,y)=>T(x).conf===T(y).conf).forEach(p=>pr.push(p));
    pr.forEach(([x,y])=>day.push([x,y,lab(d)]));
  }
  for(let rd=0;rd<3;rd++)fwWrite(rd);
  try{refreshSchedule()}catch(e){}
}
function fwRes(a,b,d){return S.results.find(g=>g.day===d&&g.type==="reg"&&((g.h===a&&g.a===b)||(g.h===b&&g.a===a)))}
function fwWL(m,d){const r=fwRes(m[0],m[1],d);if(r){const w=r.hs>r.as?r.h:r.a;return [w,w===m[0]?m[1]:m[0],r]}const w=ovr(T(m[0]))>=ovr(T(m[1]))?m[0]:m[1];return [w,w===m[0]?m[1]:m[0],null]}
function fwMatches(rd){
  const f=S.fw.f;let M=[[f[0],f[1]],[f[2],f[3]],[f[4],f[5]],[f[6],f[7]]];
  for(let r=0;r<rd;r++){const q=M.map(m=>fwWL(m,FW_D[r]));
    M=r===0?[[q[0][0],q[1][0]],[q[2][0],q[3][0]],[q[0][1],q[1][1]],[q[2][1],q[3][1]]]:[[q[0][0],q[1][0]],[q[0][1],q[1][1]],[q[2][0],q[3][0]],[q[2][1],q[3][1]]]}
  return M;
}
function fwWrite(rd){
  const F=S.fw,fs=new Set(F.f),day=S.schedule[FW_D[rd]];
  for(let i=day.length-1;i>=0;i--)if(fs.has(day[i][0])||fs.has(day[i][1]))day.splice(i,1);
  for(const m of fwMatches(rd))day.push([m[0],m[1],F.ev+1]);
}
function fwFinish(){
  const F=S.fw;if(!F||F.place)return;const pl={};fwMatches(2).forEach((m,i)=>{const [w,l,r]=fwWL(m,FW_D[2]);if(r){pl[w]=i*2+1;pl[l]=i*2+2}});
  if(Object.keys(pl).length<8)return;F.place=pl;const u=S.user,me=pl[u],nm=EVENTS[F.ev],ch=+Object.keys(pl).find(x=>pl[x]===1);
  if(me===1)news(`🏆 ${T(u).name} won the ${nm}! Three games in three days.`);else news(`🦃 ${T(u).name} finished ${ordinal(me)} at the ${nm}. ${T(ch).name} won it.`);
  if(ch!==u)wire("Feast Week",`${T(ch).name} win the ${nm}.`);
  S.fwHist=(S.fwHist||[]).concat({season:S.season,ev:F.ev,place:me}).slice(-40);
}
function fwRound(d){return FW_D.indexOf(d)}
function fwLabel(h,a,d){if(!fwOn())return null;const rd=fwRound(d);if(rd<0)return null;const i=fwMatches(rd).findIndex(m=>(m[0]===h&&m[1]===a)||(m[0]===a&&m[1]===h));return i<0?null:FW_RN[rd][i]}
function fwHTML(){
  if(!fwOn())return "";const F=S.fw,u=S.user,pl=F.place?F.place[u]:null;
  const col=rd=>{const d=FW_D[rd],M=fwMatches(rd),known=rd===0||(S.phase==="regular"?S.day>=d:true);
    return `<div class="fw36-c"><h4>${esc(fmtDate(dayDate(d)))}</h4>${M.map((m,i)=>{const r=fwRes(m[0],m[1],d),wn=r?(r.hs>r.as?r.h:r.a):null;
      const tm=x=>`<div class="fw36-t ${x===u?"me":""} ${r?(wn===x?"w":"l"):""}"><span>${badge(T(x))} ${esc(T(x).name)}</span><b class="num">${r?(r.h===x?r.hs:r.as):""}</b></div>`;
      return `<div class="fw36-m ${known?"":"proj"}"><span class="sub">${FW_RN[rd][i]}${known?"":" · projected"}</span>${tm(m[0])}${tm(m[1])}</div>`}).join("")}</div>`};
  return `<div class="panel" data-c="amber"><h3>🦃 ${esc(EVENTS[F.ev])}</h3><p class="sub">Eight teams, three days, neutral floor. Everyone plays three games: win and you move toward the title, lose and you play for 5th. Later rounds show who you'd face if the favorites win until the games are played.${pl?` You finished <b>${ordinal(pl)}</b>.`:""}</p><div class="fw36">${col(0)}${col(1)}${col(2)}</div></div>`;
}
function fwStrip(){
  if(!fwOn()||S.phase!=="regular")return "";const rd=fwRound(S.day);if(rd<0)return "";const u=S.user,M=fwMatches(rd),i=M.findIndex(m=>m.includes(u));if(i<0)return "";
  const nxt=rd===0?"Win and you're in the semifinals.":rd===1?(i<2?"Win and you play for the title.":"Win and you play for 5th."):i===0?"This one is for the trophy.":"Last game of the trip.";
  return `<div class="panel fw36-s" data-c="amber"><b>🦃 ${esc(EVENTS[S.fw.ev])} · ${FW_RN[rd][i]}</b><span class="sub">${nxt}</span></div>`;
}

// ---------- Conference challenges (early December) ----------
const CH_DAY=7;
const CH_FIX=[[0,3,"ACC–SEC Challenge"],[2,4,"Big 12–Big East Battle"]];
const chOn=()=>G25()&&S.chal&&S.chal.season===S.season;
function chBuild(days){
  const confAvg=ci=>{const m=S.teams.filter(t=>t.conf===ci);return m.length?m.reduce((s,t)=>s+ovr(t),0)/m.length:0};
  const pairs=CH_FIX.map(x=>x.slice()),used=new Set(pairs.flatMap(p=>[p[0],p[1]]));
  const rest=CONFS.map((c,i)=>i).filter(i=>!used.has(i)&&S.teams.some(t=>t.conf===i)).sort((a,b)=>confAvg(b)-confAvg(a));
  for(let i=0;i+1<rest.length;i+=2)pairs.push([rest[i],rest[i+1],`${CONFS[rest[i]]}–${CONFS[rest[i+1]]} Challenge`]);
  const played=new Set();days.forEach((day,d)=>{if(d!==CH_DAY)for(const [h,a] of day)played.add(pairKey(h,a))});
  const day=days[CH_DAY],list=[],take=new Set();
  for(const [ca,cb,name] of pairs){
    const A=S.teams.filter(t=>t.conf===ca).sort((x,y)=>ovr(y)-ovr(x)).map(t=>t.id),B=S.teams.filter(t=>t.conf===cb).sort((x,y)=>ovr(y)-ovr(x)).map(t=>t.id),g=[];
    for(let i=0;i<Math.min(A.length,B.length);i++){if(played.has(pairKey(A[i],B[i])))continue;g.push((i+S.season)%2?[A[i],B[i]]:[B[i],A[i]]);take.add(A[i]);take.add(B[i])}
    if(g.length)list.push({a:ca,b:cb,name,g});
  }
  const orph=[];for(let i=day.length-1;i>=0;i--){const [h,a]=day[i];if(take.has(h)||take.has(a)){if(!take.has(h))orph.push(h);if(!take.has(a))orph.push(a);day.splice(i,1)}}
  for(const c of list)for(const [h,a] of c.g)day.push([h,a,0]);
  gm36(orph,(x,y)=>T(x).conf===T(y).conf||played.has(pairKey(x,y))).forEach(([x,y])=>day.push(r36()<.5?[x,y,0]:[y,x,0]));
  S.chal={season:S.season,list};
}
function chOf(h,a){if(!chOn())return null;return S.chal.list.find(c=>c.g.some(([x,y])=>(x===h&&y===a)||(x===a&&y===h)))||null}
function chMine(){if(!chOn())return null;const cf=T(S.user).conf;return S.chal.list.find(c=>c.a===cf||c.b===cf)||null}
function chTally(c){let a=0,b=0;for(const [h,aw] of c.g){const r=S.results.find(g=>g.day===CH_DAY&&g.h===h&&g.a===aw);if(!r)continue;const w=r.hs>r.as?r.h:r.a;T(w).conf===c.a?a++:b++}return [a,b]}
function chFinish(){
  if(!chOn()||S.chal.done)return;S.chal.done=true;const u=S.user;
  for(const c of S.chal.list){const [a,b]=chTally(c);c.res=[a,b];const win=a>b?c.a:b>a?c.b:null;
    const mine=c.a===T(u).conf||c.b===T(u).conf,fixed=CH_FIX.some(x=>x[2]===c.name);
    const txt=win==null?`The ${c.name} ended in a ${a}-${b} tie.`:`The ${CONFS[win]} won the ${c.name}, ${Math.max(a,b)}-${Math.min(a,b)}.`;
    if(mine){const r=S.results.find(g=>g.day===CH_DAY&&(g.h===u||g.a===u)),me=r&&chOf(r.h,r.a)===c?((r.hs>r.as?r.h:r.a)===u?" You held up your end.":" Your loss didn't help."):"";news(`🤝 ${txt}${me}`)}
    else if(fixed)wire("Challenge",txt);
  }
}
function chHTML(){
  const c=chMine();if(!c)return "";const u=S.user,[a,b]=chTally(c),done=S.chal.done;
  return `<div class="panel" data-c="blue"><h3>🤝 ${esc(c.name)}</h3><p class="sub">One night in early December, every team in the two conferences plays a matchup set by preseason strength. Conference pride is on the line.</p>
    <p class="num"><b>${esc(CONFS[c.a])} ${a}</b> · <b>${esc(CONFS[c.b])} ${b}</b>${done?(a===b?" · tied":` · ${esc(CONFS[a>b?c.a:c.b])} win`):""}</p>
    <table class="tbl ch36"><tbody>${c.g.map(([h,aw])=>{const r=S.results.find(g=>g.day===CH_DAY&&g.h===h&&g.a===aw),me=h===u||aw===u;
      return `<tr class="${me?"me":""}"><td>${esc(T(aw).name)} <span class="sub">at</span> ${esc(T(h).name)}</td><td class="n">${r?`<b>${esc(T(r.hs>r.as?r.h:r.a).abbr)}</b> ${Math.max(r.hs,r.as)}-${Math.min(r.hs,r.as)}`:'<span class="muted">—</span>'}</td></tr>`}).join("")}</tbody></table></div>`;
}

// ---------- Locker room situations ----------
const SIT={
  tech:{per:["hothead"],t:p=>`${p.n} picked up a technical, then got into it with a teammate at practice.`,o:[["Suspend him one game","sus"],["Talk it out privately","talk"],["Let it go","let"]]},
  role:{per:["diva"],t:p=>`${p.n} told reporters he isn't getting enough shots.`,o:[["Promise him a featured role","promise"],["Call him out in front of the team","callout"],["Ignore it","let"]]},
  home:{per:["quiet"],yr0:true,t:p=>`${p.n} is homesick and has been talking about going home.`,o:[["Fly his family in for a game","fam"],["Pair him with a captain","pair"],["Give him space","space"]]},
  gym:{per:["grinder"],t:p=>`${p.n} wants keys to the gym for late-night shooting.`,o:[["Hand him the keys","yes"],["Make him rest","rest"]]},
  meet:{per:["leader"],lose:true,t:p=>`After the losses, ${p.n} wants to hold a players-only meeting.`,o:[["Let the players handle it","allow"],["Run the meeting yourself","coach"]]},
  bench:{per:["team"],t:p=>`${p.n} offered to come off the bench so a struggling teammate can get his confidence back.`,o:[["Accept the offer","acc"],["Thank him, keep the lineup","dec"]]},
  curfew:{per:["hothead","diva","quiet","grinder","leader","team"],t:p=>`${p.n} missed curfew on the last road trip.`,o:[["Suspend him one game","sus"],["Extra conditioning","cond"],["Let it slide","let"]]},
};
function sitRoll(){
  if(!G25()||(S.phase!=="regular"&&S.phase!=="ctourn"))return;const me=T(S.user);
  if(S.sit&&S.sit.season===S.season&&S.sit.cur){S.sit.cur.age=(S.sit.cur.age||0)+1;if(S.sit.cur.age>=3)sitPick("auto");return}
  if(gamesPlayed(S.user)<3||r36()>.11)return;
  const losing=(S.mo&&S.mo[S.user]||0)<=-1.2,ros=me.roster.filter(p=>!p.rsNow&&!p.inj);for(const p of ros)relInit(p);
  const opts=[];for(const p of ros)for(const k in SIT){const s=SIT[k];if(!s.per.includes(p.per))continue;if(s.yr0&&(p.yr||0)>0)continue;if(s.lose&&!losing)continue;if(k==="bench"&&!starters(me).includes(p))continue;opts.push([p,k,k==="curfew"?(p.per==="hothead"||p.per==="diva"?.6:.15):1])}
  if(!opts.length)return;let tot=opts.reduce((s,x)=>s+x[2],0)*r36(),c=opts[0];for(const x of opts){tot-=x[2];if(tot<=0){c=x;break}}
  S.sit={season:S.season,cur:{k:c[1],pid:c[0].id,txt:SIT[c[1]].t(c[0]),age:0}};
}
function sitPick(v){
  const C=S.sit&&S.sit.cur;if(!C)return;S.sit.cur=null;const me=T(S.user),p=me.roster.find(x=>x.id===C.pid);if(!p)return;
  const mates=me.roster.filter(q=>q!==p),all=n=>mates.forEach(q=>relAdj(q,n));let out="";
  if(v==="auto"){relAdj(p,-2);all(-1);out=`You never addressed it with ${p.n}. The locker room noticed.`}
  else switch(v){
    case "sus":if(!p.inj){p.inj=1;p.sus36=S.season}relAdj(p,-6);all(1);out=`${p.n} is suspended for the next game. Teammates respect the standard.`;break;
    case "talk":if(r36()<.62){relAdj(p,5);out=`${p.n} apologized to the team. Problem solved.`}else{relAdj(p,-3);all(-1);out=`The talk didn't stick. ${p.n} was back at it a week later.`}break;
    case "let":relAdj(p,2);all(-2);out=`You let it go. ${p.n} is fine with that. Some teammates aren't.`;break;
    case "promise":relAdj(p,8);if(!p.promise||p.promise.season!==S.season)p.promise={k:"feat",t:"Featured role",season:S.season};out=`You promised ${p.n} a featured role. He'll expect top-3 shots on the team by season's end.`;break;
    case "callout":if(r36()<.5){relAdj(p,6);all(1);out=`${p.n} took it to heart and played his best ball of the year.`}else{relAdj(p,-10);out=`${p.n} took it personally. Your relationship took a hit.`}break;
    case "fam":relAdj(p,12);if(S.fin)ledAdd("ops",-.012);out=`His family made the trip. ${p.n} looked like himself again.`;break;
    case "pair":{const cp=(typeof captains==="function"?captains():[]).map(id=>PL[id]).filter(q=>q&&q!==p)[0];if(cp){relAdj(p,7);relAdj(cp,1);out=`${cp.n} took ${p.n} under his wing.`}else{relAdj(p,3);out=`With no captain named yet, it only helped a little.`}break}
    case "space":if(r36()<.5){relAdj(p,3);out=`${p.n} worked through it on his own.`}else{relAdj(p,-8);out=`${p.n} is still struggling. Watch for a transfer.`}break;
    case "yes":{relAdj(p,4);const x=r36();if(x<.55&&p.ovr<(p.pot||99)){p.ovr++;out=`The extra reps paid off: ${p.n} is up to ${p.ovr} OVR.`}else if(x>.85&&!p.inj){p.inj=1;out=`${p.n} wore himself down and will sit a game.`}else out=`${p.n} is putting in the hours.`;break}
    case "rest":relAdj(p,-2);out=`${p.n} grumbled, but his legs will thank you in March.`;break;
    case "allow":if(r36()<.65){all(3);S.mo[S.user]=clamp((S.mo[S.user]||0)+.6,-3,3);out=`The players-only meeting cleared the air.`}else out=`The meeting didn't change much.`;break;
    case "coach":all(1);out=`You ran the meeting. Everyone heard the same message.`;break;
    case "acc":relAdj(p,4);all(2);out=`${p.n}'s gesture went over well. Adjust the depth chart if you want to make the swap.`;break;
    case "dec":relAdj(p,1);out=`${p.n} keeps his spot.`;break;
    case "cond":relAdj(p,-2);all(1);out=`${p.n} ran stairs at 6 a.m. Message received.`;break;
  }
  CHEMC.k=null;relLog(out);news(`🧠 ${out}`);
}
function sitCard(){
  const C=G25()&&S.sit&&S.sit.season===S.season?S.sit.cur:null;if(!C)return "";const p=PL[C.pid];
  return `<div class="panel sit36" data-c="bad"><div class="row" style="justify-content:space-between"><h3>🧠 Locker room</h3><span class="tag bad">Your call</span></div><p>${esc(C.txt)}${p?` <span class="sub">(${esc(PERS[p.per]?PERS[p.per][0]:p.per)})</span>`:""}</p>
    <div class="row">${SIT[C.k].o.map(([l,v])=>`<button class="btn ghost" data-act="sitPick" data-v="${v}">${esc(l)}</button>`).join("")}</div><p class="sub">If you don't answer within a few games, the team decides you let it go.</p></div>`;
}

// ---------- Coaching legacy ----------
// Retired coaches only: Division I wins, national titles, Final Fours.
const LEG36=[["Mike Krzyzewski","Duke",1202,5,13],["Jim Boeheim","Syracuse",1015,1,5],["Roy Williams","North Carolina",903,3,9],["Bob Knight","Indiana",902,3,5],["Dean Smith","North Carolina",879,2,11],["Jim Calhoun","UConn",877,3,4],["Adolph Rupp","Kentucky",876,4,6],["Eddie Sutton","Oklahoma State",806,0,3],["Lute Olson","Arizona",781,1,5],["Henry Iba","Oklahoma State",767,2,4],["Denny Crum","Louisville",675,2,6],["John Wooden","UCLA",664,10,12],["Jay Wright","Villanova",642,2,4],["John Thompson","Georgetown",596,1,3]];
const legScore=(w,t,f)=>Math.round(w+t*40+f*12);
function myLeg(){const H=S.history||[];let w=0,l=0,t=0,f=0,apps=0;for(const h of H){w+=h.w;l+=h.l;if(h.champ===h.team)t++;if(/Final Four|National Championship|National champions/i.test(h.result||""))f++;if(h.seed)apps++}return {w,l,t,f,apps,n:H.length,sc:legScore(w,t,f)}}
function legHTML(){
  if(!G25())return "";const M=myLeg(),rows=LEG36.map(([n,s,w,t,f])=>({n,s,w,t,f,sc:legScore(w,t,f)})).concat({n:`You (${coachNm()})`,s:T(S.user).name,w:M.w,t:M.t,f:M.f,sc:M.sc,me:true}).sort((a,b)=>b.sc-a.sc);
  const rank=rows.findIndex(r=>r.me)+1,byW=LEG36.slice().sort((a,b)=>a[2]-b[2]),nextW=byW.find(x=>x[2]>M.w),nextS=rows[rank-2];
  return `<div class="panel" data-c="amber"><h3>👔 Coaching legacy</h3><p class="sub">You against the legends: wins plus 40 per national title and 12 per Final Four. Completed seasons only.</p>
    <p class="num">${M.n} season${M.n===1?"":"s"} · ${M.w}-${M.l} · ${M.t} title${M.t===1?"":"s"} · ${M.f} Final Four${M.f===1?"":"s"} · ${M.apps} NCAA bid${M.apps===1?"":"s"} · Legacy score <b>${M.sc}</b> (${ordinal(rank)} of ${rows.length})</p>
    ${nextW?`<p class="sub">${nextW[2]-M.w} more wins to pass ${esc(nextW[0])} (${nextW[2]}).${nextS?` Next on the legacy list: ${esc(nextS.n)}, ${nextS.sc-M.sc} points ahead.`:""}</p>`:`<p class="sub">You have more wins than every retired coach on this list.</p>`}
    <table class="tbl leg36"><thead><tr><th>#</th><th>Coach</th><th class="n">W</th><th class="n">Titles</th><th class="n">FF</th><th class="n">Score</th></tr></thead><tbody>${rows.map((r,i)=>`<tr class="${r.me?"me":""}"><td class="n">${i+1}</td><td>${esc(r.n)} <span class="sub">${esc(r.s)}</span></td><td class="n">${r.w}</td><td class="n">${r.t}</td><td class="n">${r.f}</td><td class="n"><b>${r.sc}</b></td></tr>`).join("")}</tbody></table></div>`;
}
function legAfter(prev){const M=myLeg();for(const [n,,w] of LEG36)if(prev.w<w&&M.w>=w)news(`👔 Career win No. ${M.w}: you passed ${n} (${w}) on the all-time list.`)}

// ---------- Fan pulse & talk radio ----------
function fan(){if(!S.fan36||S.fan36.team!==S.user)S.fan36={team:S.user,v:60,h:[]};return S.fan36}
const fanLabel=v=>v>=82?"Delirious":v>=68?"Fired up":v>=52?"Hopeful":v>=38?"Restless":v>=24?"Angry":"Mutiny";
function fanGame(r,wp){
  const F=fan(),u=S.user,won=(r.hs>r.as?r.h:r.a)===u,o=r.h===u?r.a:r.h,mg=Math.abs(r.hs-r.as),riv=rivalryOf(r.h,r.a),big=r.type==="ncaa"||r.type==="ct";
  let d=won?(1-wp)*8+.6:-wp*8-.6;if(riv)d*=1.5;if(big)d*=1.4;if(!won&&mg>=20)d-=1.5;if(won&&rankOf(o)<=25)d+=1;
  F.v=clamp(Math.round((F.v+d+(55+T(u).pres*2-F.v)*.03)*10)/10,0,100);F.h.push(Math.round(F.v));if(F.h.length>40)F.h.shift();
  if(S.phase==="regular"&&S.day%3===0||r.type!=="reg")radioShow(r,won,o);
}
const RAD_HOST=["Big Mike","Tony \"The Truth\" Vance","Coach Duff","Rhonda Reyes"],RAD_SHOW=["The Full-Court Press","Hoops After Dark","The Fast Break","Sports Line"];
const RAD_NAMES=["Dave","Gary","Linda","Marcus","Tammy","Earl","Kevin","Shawn","Deb","Ray","Phil","Nicole","Big Steve","Jerome","Carl","Tina"];
const RAD_PLACES=["on the east side","in the parking lot","on his lunch break","from the tailgate","longtime listener","first-time caller","calling from the car","season-ticket holder since '89"];
function radioShow(r,won,o){
  const F=fan(),v=F.v,u=S.user,me=T(u),rec=record(u),coach=`Coach ${coachNm()}`,on=T(o).name;
  const band=v>=82?[`${coach} is the best coach in the country. I said it.`,`Book the Final Four hotel now. I'm serious.`,`Name the court after him. Do it this week.`]:
    v>=68?[`This team is fun. I just want more threes.`,`The rotation's a little long but I'll take ${rec.w}-${rec.l}.`,`Defense travels. This team can make a run.`]:
    v>=52?[`I don't know what this team is yet.`,`Somebody explain the late-game offense to me.`,`Good, not great. March will tell us.`]:
    v>=38?[`This is not the standard at ${me.name}.`,`Play the freshmen! What are we saving them for?`,`I love the program. I don't love this.`]:
    [`I'm done. Canceling my season tickets.`,`Fire him today. I'll drive him to the airport myself.`,`The AD needs to make a call before recruits notice.`];
  const res=won?[`How about that win over ${on}?`,`Beating ${on} like that? That's our team.`]:[`That loss to ${on} was embarrassing.`,`How do you lose to ${on}?`];
  const nm=RAD_NAMES.slice().sort(()=>r36()-.5),lines=[{w:nm[0]+", "+rp36(RAD_PLACES),t:rp36(res)},{w:nm[1]+", "+rp36(RAD_PLACES),t:rp36(band)},{w:nm[2]+", "+rp36(RAD_PLACES),t:rp36(band)}];
  if(lines[1].t===lines[2].t)lines.pop();
  S.radio36={k:dayKey(),date:phaseDate(),host:rp36(RAD_HOST),show:rp36(RAD_SHOW),lines,v:Math.round(v)};
}
function fanHTML(){
  if(!G25())return "";const F=fan(),R=S.radio36,v=Math.round(F.v),c=v>=68?"good":v>=45?"amber":"bad";
  const sp=F.h.length>1?`<svg viewBox="0 0 100 24" class="fan36-sp" preserveAspectRatio="none"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="${F.h.map((x,i)=>`${(i/(F.h.length-1)*100).toFixed(1)},${(23-x/100*22).toFixed(1)}`).join(" ")}"/></svg>`:"";
  return `<div class="panel" data-c="blue"><div class="row" style="justify-content:space-between"><h3>📻 Fan pulse</h3><span class="tag ${c}">${fanLabel(v)} · ${v}</span></div>${sp}
    <p class="sub">Beating good teams and rivals lifts the fan base, and bad losses sink it. A happy fan base fills the arena.</p>
    ${R?`<div class="radio36"><div class="sub">${esc(R.show)} with ${esc(R.host)} · ${esc(R.date)}</div>${R.lines.map(x=>`<p>📞 <b>${esc(x.w)}:</b> "${esc(x.t)}"</p>`).join("")}</div>`:""}</div>`;
}

function patch36(){
  const ms=makeSchedule;makeSchedule=function(){const d=ms();try{if(G25())chBuild(d)}catch(e){}return d};
  const so=swapOptions;swapOptions=function(d){const out=so(d);try{if(chOn()&&d===CH_DAY){const cur=myPair(d);if(cur&&chOf(cur[0],cur[1]))return [];return out.filter(o=>!chOf(o.p[0],o.p[1]))}}catch(e){}return out};
  const cg=currentGames;currentGames=function(){const G=cg();try{if(S.phase==="regular"&&G25())for(const g of G){const c=S.day===CH_DAY?chOf(g.h,g.a):null;if(c)g.label=c.name;const f=fwLabel(g.h,g.a,S.day);if(f)g.label=EVENTS[S.fw.ev]+" · "+f}}catch(e){}return G};
  const ap=advancePhase;advancePhase=function(games){ap(games);try{if(fwOn()&&S.phase==="regular"){const rd=fwRound(S.day);if(rd>0)fwWrite(rd);if(S.day===FW_D[2]+1)fwFinish()}if(S.phase==="regular"&&S.day===CH_DAY+1)chFinish()}catch(e){}};
  const pr=playRound;playRound=function(r){
    try{fwBuild()}catch(e){}
    const n0=S.results.length,ug=G25()?userGame():null,wp=ug?(ug.h===S.user?winProb(ug.h,ug.a,ug.neutral):1-winProb(ug.h,ug.a,ug.neutral)):.5,leg0=G25()&&S.phase!=="offseason"?myLeg():null;
    const x=pr(r);
    try{if(G25()){const mine=S.results.slice(n0).find(g=>g.h===S.user||g.a===S.user);if(mine&&ug)fanGame(mine,wp);sitRoll();if(leg0&&S.phase==="offseason")legAfter(leg0)}}catch(e){}return x};
  const ls=ACT.lockSched;ACT.lockSched=function(d){ls&&ls(d);try{fwBuild()}catch(e){}};
  const ts=tabSchedule;tabSchedule=function(){let h=ts();try{if(G25()){const c=chMine(),g=c&&myPair(CH_DAY)&&chOf(...myPair(CH_DAY));if(g){const ds=esc(fmtDate(dayDate(CH_DAY))),i=h.indexOf(ds),j=i<0?-1:h.indexOf('<span class="tag">Non-conf</span>',i);if(j>0&&j<h.indexOf("</tr>",i))h=h.slice(0,j)+`<span class="tag">${esc(g.name)}</span>`+h.slice(j+33)}h+=fwHTML()+chHTML()}}catch(e){}return h};
  const nc=nextCard;nextCard=function(){const h=nc();try{if(G25())return sitCard()+fwStrip()+h+fanHTML()}catch(e){}return h};
  const th=tabHistory;tabHistory=function(){return (G25()?legHTML():"")+th()};
  const ta=tabArena;tabArena=function(){return (G25()?fanHTML():"")+ta()};
  const af=attFill;attFill=function(r,tid){let f=af(r,tid);try{if(G25()&&tid===S.user&&S.fan36&&S.fan36.team===S.user)f=clamp(f+(S.fan36.v-55)/400,.15,1)}catch(e){}return f};
  const ss0=startSeason;startSeason=function(y){ss0(y);try{if(G25()&&S.fan36&&S.fan36.team===S.user){const F=S.fan36;F.v=Math.round((F.v*.6+(55+T(S.user).pres*2)*.4)*10)/10;F.h=[Math.round(F.v)]}S.sit=null}catch(e){}};
  const nw=news;news=function(txt){if(typeof txt==="string"&&/ is back from injury\.$/.test(txt)&&S&&S.user!=null){const p=T(S.user).roster.find(q=>q.sus36===S.season&&txt.includes(q.n));if(p){p.sus36=0;txt=txt.replace("is back from injury.","has served his suspension.")}}return nw(txt)};
  Object.assign(ACT,{sitPick(d){sitPick(d.v)}});
}
