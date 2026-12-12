// ===================== PLAYER JOURNEYS: FOUR-YEAR STORIES THAT REMEMBER =====================
// Every player in your program gets a story that builds across seasons: where he came from, the nights
// he'll never forget, how he reacted when you challenged him, how he grew, and how it ended.
// The story stays after he leaves, so your alumni are people you remember, not just names.

const STATE44={DUKE:"NC",UNC:"NC",LOU:"KY",CLEM:"SC",UVA:"VA",MIA:"FL",NCST:"NC",WAKE:"NC",SYR:"NY",PITT:"PA",FSU:"FL",GT:"GA",VT:"VA",BC:"MA",ND:"IN",SMU:"TX",STAN:"CA",CAL:"CA",
  MSU:"MI",MICH:"MI",PUR:"IN",IND:"IN",ILL:"IL",WIS:"WI",IOWA:"IA",OSU:"OH",MD:"MD",RUTG:"NJ",NW:"IL",MINN:"MN",NEB:"NE",PSU:"PA",UCLA:"CA",USC:"CA",ORE:"OR",UW:"WA",
  KU:"KS",HOU:"TX",ISU:"IA",BAY:"TX",TTU:"TX",BYU:"UT",ARIZ:"AZ",CIN:"OH",KSU:"KS",TCU:"TX",WVU:"WV",UCF:"FL",UTAH:"UT",COLO:"CO",OKST:"OK",ASU:"AZ",
  UK:"KY",AUB:"AL",BAMA:"AL",TENN:"TN",FLA:"FL",ARK:"AR",TAMU:"TX",MISS:"MS",MSST:"MS",MIZ:"MO",TEX:"TX",OU:"OK",LSU:"LA",UGA:"GA",VAN:"TN",SC:"SC",
  UCONN:"CT",NOVA:"PA",MARQ:"WI",CREI:"NE",SJU:"NY",XAV:"OH",PROV:"RI",BUT:"IN",HALL:"NJ",GTWN:"DC",DEP:"IL",
  GONZ:"WA",SMC:"CA",SF:"CA",SCU:"CA",WSU:"WA",ORST:"OR",LMU:"CA",PEPP:"CA",PORT:"OR",SD:"CA",PAC:"CA",SEA:"WA",
  SDSU:"CA",USU:"UT",UNM:"NM",BSU:"ID",CSU:"CO",UNLV:"NV",NEV:"NV",WYO:"WY",FRES:"CA",AFA:"CO",GCU:"AZ",HAW:"HI",UTEP:"TX",
  DAY:"OH",VCU:"VA",SLU:"MO",LUC:"IL",GMU:"VA",RICH:"VA",DAV:"NC",URI:"RI",SBU:"NY",DUQ:"PA",SJOE:"PA",GW:"DC",FOR:"NY",LAS:"PA",
  MEM:"TN",FAU:"FL",WICH:"KS",UNT:"TX",UAB:"AL",TEM:"PA",TULN:"LA",USF:"FL",CLT:"NC",TLSA:"OK",ECU:"NC",RICE:"TX",UTSA:"TX",WRST:"OH"};
const stOf44=p=>{try{const h=hometown(p);return (h.split(",").pop()||"").trim()}catch(e){return ""}};
const isHome44=(p,t)=>!!STATE44[t.abbr]&&stOf44(p)===STATE44[t.abbr];
function J44(id){S.j44=S.j44||{};return S.j44[id]||(S.j44[id]=[])}
function chap44(id,i,t,key){if(!G25())return;const L=J44(id);if(key&&L.some(c=>c.k===key))return;L.push({y:S.season,i,t,k:key||null});if(L.length>14)L.splice(1,1)}
function seed44(){
  if(!G25())return;const me=T(S.user);
  for(const p of me.roster){if(S.j44&&S.j44[p.id]&&S.j44[p.id].some(c=>c.k==="arrive"))continue;
    const town=(()=>{try{return hometown(p)}catch(e){return ""}})(),home=isHome44(p,me);
    const how=(p.ex||[]).length?`Transferred in from ${T(p.ex[p.ex.length-1]).name}.`:p.yr===0?`Signed as a ${p.st||3}-star ${p.pos} out of ${town}.`:`Already on the roster when you arrived. ${p.pos} from ${town}.`;
    J44(p.id).unshift({y:p.yr===0||(p.ex||[]).length?S.season:Math.max(S.season-(p.yr||0),S.season-3),i:home?"🏡":"✍️",t:how+(home?` A hometown kid — he grew up rooting for ${me.name}.`:""),k:"arrive"})}
}
const QUOTES44={
  starter:["I've been waiting for this. I won't let you down.","Coach believes in me. Time to prove him right.","Just doing what I've been doing in practice."],
  captain:["It's an honor. These guys are my brothers.","I'll lead by example. First one in, last one out.","Means a lot. I came here to be a leader."],
  praise:["Appreciate that, Coach. Just playing my game.","Means a lot hearing that from you.","We're just getting started."],
  challengeGood:["Heard you, Coach. Watch me.","Fair. I'll be better.","Say less."],
  challengeBad:["I don't think that was fair.","I'm doing everything you ask.","...Okay."],
};
const pq44=k=>QUOTES44[k][Math.floor(Math.random()*QUOTES44[k].length)];
function react44(p,k,txt,icon){const q=pq44(k);chap44(p.id,icon,`${txt} His reaction: "${q}"`);try{news(`💬 ${p.n}: "${q}"`)}catch(e){}}
function afterGame44(){
  if(!G25())return;const L=S.lastGame,u=S.user;if(!L||(L.home!==u&&L.away!==u)||L._j44)return;L._j44=1;const o=L.home===u?L.away:L.home,won=L.score[u]>L.score[o];
  for(const p of T(u).roster){const b=L.box[p.id];if(!b)continue;const pts=Math.round(b.pts);
    if(pts>(p.ch44||0)&&p.s.g>3&&pts>=20){p.ch44=pts;const t=`Career high: ${pts} points ${L.home===u?"vs":"at"} ${T(o).name}${won?" in a win":""}.`,J=J44(p.id),ex=J.find(c=>c.k===`ch${S.season}`);if(ex)ex.t=t;else chap44(p.id,"🔥",t,`ch${S.season}`)}else if(pts>(p.ch44||0))p.ch44=pts;
    if(p.chal44&&p.chal44.s===S.season){const avg=p.s.g>1?(p.s.pts-pts)/(p.s.g-1):0;
      if(pts>=avg+5){chap44(p.id,"💪",`Answered your challenge with ${pts} points against ${T(o).name}.`);news(`💪 ${p.n} answered the challenge: ${pts} points.`);p.rel=Math.min(100,(p.rel??60)+4)}
      else if(pts<avg-4){chap44(p.id,"😶",`Struggled after you called him out: ${pts} points.`)}p.chal44=null}}
}
function seasonEnd44(){
  if(!G25())return;const u=S.user,me=T(u),st=starters(me);
  for(const p of me.roster){if(!p.s||!p.s.g)continue;const g=p.s.g,ppg=(p.s.pts/g).toFixed(1),rpg=((p.s.orb+p.s.drb)/g).toFixed(1),apg=(p.s.ast/g).toFixed(1);
    const aw=(p.aw||[]).filter(a=>String(a).includes(String(S.season)));const grew=p.o44!=null&&p.ovr-p.o44>=4?` Grew from ${p.o44} to ${p.ovr} OVR.`:"";
    chap44(p.id,aw.length?"🏅":"📊",`${seasonLabel(S.season)}: ${ppg} ppg, ${rpg} rpg, ${apg} apg${st.includes(p)?" as a starter":" off the bench"}.${aw.length?" "+aw.slice(0,2).join(", ")+".":""}${grew}`,`se${S.season}`);p.o44=p.ovr}
}
function departed44(){
  // Write the final chapter for anyone who left the program this offseason.
  if(!G25()||!S.alumni)return;for(const a of S.alumni.slice(-40)){if(!S.j44||!S.j44[a.id]||S.j44[a.id].some(c=>c.k==="end"))continue;
    const why=a.left||"Moved on",car=(a.car||[]).filter(r=>r.t===S.user),gp=car.reduce((x,r)=>x+(r.s[0]||0),0),pts=car.reduce((x,r)=>x+(r.s[2]||0),0);const tail=gp?` ${car.length} season${car.length>1?"s":""} with ${T(S.user).name}: ${gp} games, ${pts} points.`:"";chap44(a.id,/Graduat/.test(why)?"🎓":/draft|Drafted/i.test(why)?"🏀":/portal|left/i.test(why)?"🚪":"👋",`${why}.${tail}`,"end")}
}
function journeyHTML44(id,compact){
  const L=S.j44&&S.j44[id];if(!L||!L.length)return "";const list=compact?L.slice(-3):L;
  return `<div class="panel jn44"><h3>📖 His story</h3><ol class="jn44-l">${list.map(c=>`<li><span class="jn44-i" aria-hidden="true">${c.i}</span><div><small>${esc(seasonLabel(c.y))}</small><span>${esc(c.t)}</span></div></li>`).join("")}</ol></div>`;
}
function alumniHTML44(){
  if(!G25())return "";const A=(S.alumni||[]).filter(a=>S.j44&&S.j44[a.id]&&S.j44[a.id].length>=3).slice(-8).reverse();if(!A.length)return "";
  return `<div class="panel jn44"><h3>👋 Where are they now</h3><p class="sub">Players who came through your program, and the moments people still talk about.</p>${A.map(a=>{const L=S.j44[a.id],best=L.filter(c=>/Career high|Answered|🏅|scholarship|BACK|beat his old team|last dance/i.test(c.i+c.t)).slice(-1)[0]||L[L.length-2];
    return `<div class="al44"><button class="plink" data-act="player" data-id="${a.id}"><b>${esc(a.n)}</b></button><span class="sub">${a.pos} · ${esc(a.left||"")} (${a.until})</span>${best?`<div class="al44-m">${best.i} ${esc(best.t)}</div>`:""}</div>`}).join("")}</div>`;
}

function patch44(){
  const ad=arcDone;arcDone=function(a,ok,msg){ad(a,ok,msg);try{if(G25())chap44(a.pid,ok?"📖":"💔",`${ARC_T[a.k]}: ${msg}`,`arc${a.k}${S.season}`)}catch(e){}};
  ARC_T.hometown="Hometown hero";
  const ar=arcs;arcs=function(){const L=ar();try{if(G25()&&!L.some(a=>a.k==="hometown")){const me=T(S.user),p=me.roster.filter(p=>isHome44(p,me)&&!L.some(a=>a.pid===p.id)).sort((a,b)=>b.ovr-a.ovr)[0];
      if(p)L.push({k:"hometown",pid:p.id,st:"active",prog:0,goal:10,txt:`${p.n} grew up in ${hometown(p)} dreaming of playing here. Can he start 10 games for his hometown team?`})}}catch(e){}return L};
  const aa=arcAfter;arcAfter=function(gm){aa(gm);try{if(!G25())return;const u=S.user,me=T(u);for(const a of arcs()){if(a.k!=="hometown"||a.st!=="active")continue;const p=PL[a.pid];if(!p)continue;
      if(starters(me).includes(p)&&S.lastGame&&S.lastGame.box[p.id]){a.prog++;if(a.prog>=a.goal)arcDone(a,true,`${p.n} is a starter for his hometown team. His family hasn't missed a game.`)}}}catch(e){}};
  const pr=playRound;playRound=function(r){const x=pr(r);try{if(G25()){seed44();afterGame44()}}catch(e){}return x};
  const bo=beginOffseason;beginOffseason=function(){try{seed44();seasonEnd44()}catch(e){}const x=bo.apply(this,arguments);try{departed44()}catch(e){}return x};
  const rs=renderHub;renderHub=function(){try{seed44()}catch(e){}rs()};
  const ms=ACT.mkStart40;ACT.mkStart40=function(d){const p=PL[+d.id],was=p&&starters(T(S.user)).includes(p);ms(d);try{if(p&&!was&&starters(T(S.user)).includes(p))react44(p,"starter","You moved him into the starting lineup.","⬆️")}catch(e){}};
  const ct=ACT.capT;ACT.capT=function(d){const before=(captains()||[]).slice();ct(d);try{const p=PL[+d.id];if(p&&!before.includes(p.id)&&captains().includes(p.id))react44(p,"captain","You named him a team captain.","©️")}catch(e){}};
  const tk=ACT.talk;ACT.talk=function(d){const p=PL[+d.id],left=talksLeft();tk(d);try{if(!p||talksLeft()>=left)return;
    if(d.k==="praise")react44(p,"praise","You praised him in front of the team.","👏");
    else if(d.k==="challenge"){p.chal44={s:S.season,g:p.s.g};react44(p,(p.rel??60)>=50?"challengeGood":"challengeBad","You challenged him to be better.","🔥")}}catch(e){}};
  const th=tabHistory;tabHistory=function(){const h=th();try{return h+alumniHTML44()}catch(e){return h}};
  const rp=renderPlayer;renderPlayer=function(){rp();try{if(!G25()||typeof app==="undefined"||!app.querySelector)return;const x=journeyHTML44(S.pv);if(!x)return;
    const after=app.querySelector(".phead");const nx=after&&after.nextElementSibling;(nx&&nx.classList.contains("panel")?nx:after).insertAdjacentHTML("afterend",x)}catch(e){}};
}
