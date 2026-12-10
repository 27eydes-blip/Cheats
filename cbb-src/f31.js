// ===================== TEAM & LOCKER ROOM =====================
// Captains, team chemistry, roster continuity, mentors, homecoming games, academics, player comparison and measurables.
const R31=()=>Math.random();

// ---------- Continuity: share of last season's minutes that came back ----------
function contPct(tid){
  const t=T(tid),y=S.season-1;let ret=0,g=0;
  for(const p of t.roster){const c=(p.car||[]).find(e=>e.y===y&&e.t===tid);if(c){ret+=c.s[1]||0;g=Math.max(g,c.s[0]||0)}}
  if(!g)return null;return clamp(Math.round(ret/(g*200*60)*100),0,100);
}
function contRank(tid){const all=S.teams.map(t=>[t.id,contPct(t.id)]).filter(x=>x[1]!=null).sort((a,b)=>b[1]-a[1]);const i=all.findIndex(x=>x[0]===tid);return i<0?null:i+1}

// ---------- Captains ----------
function leadScore(p){return (p.yr||0)*12+p.ovr*.35+(p.per==="leader"?16:p.per==="team"?8:p.per==="diva"||p.per==="hothead"?-8:0)+((p.rel??60)-60)*.15}
function captains(){
  if(!G25())return [];const C=S.capt;const ros=T(S.user).roster;
  if(!C||C.season!==S.season){const ids=ros.slice().sort((a,b)=>leadScore(b)-leadScore(a)).slice(0,2).map(p=>p.id);S.capt={season:S.season,ids,auto:true}}
  S.capt.ids=S.capt.ids.filter(id=>ros.some(p=>p.id===id));return S.capt.ids;
}

// ---------- Chemistry ----------
let CHEMC={k:null,v:{}};
function chem(tid){
  const key=S.season+"|"+S.results.length+"|"+(S.capt?S.capt.ids.join():"");if(CHEMC.k!==key)CHEMC={k:key,v:{}};if(CHEMC.v[tid]!=null)return CHEMC.v[tid];
  const t=T(tid),cp=contPct(tid),parts=[];let v=50;
  const c=cp==null?50:cp;v+=(c-50)*.3;parts.push([`Continuity ${cp==null?"(new dynasty)":cp+"%"}`,(c-50)*.3]);
  const gp=gamesPlayed(tid),fam=Math.min(10,gp*.45);v+=fam;parts.push(["Games played together",fam]);
  const rot=t.roster.slice().sort((a,b)=>b.ovr-a.ovr).slice(0,9),bad=rot.filter(p=>p.per==="diva"||p.per==="hothead").length,good=rot.filter(p=>p.per==="leader"||p.per==="team").length;
  const pv=good*1.5-bad*2;v+=pv;parts.push(["Personalities in the rotation",pv]);
  if(tid===S.user&&G25()){const ids=captains(),cps=ids.map(id=>PL[id]).filter(Boolean);const cv=cps.length?3+cps.reduce((s,p)=>s+(p.yr>=2?1.5:0)+(p.per==="leader"?1.5:0),0):0;v+=cv;parts.push(["Captains",cv]);
    const rel=t.roster.reduce((s,p)=>s+(p.rel??60),0)/Math.max(1,t.roster.length),rv=(rel-60)*.3;v+=rv;parts.push(["Player happiness",rv]);
    const mo=(S.mo&&S.mo[tid]||0)*1.2;v+=mo;parts.push(["Recent results",mo])}
  else{const mo=(S.mo&&S.mo[tid]||0)*1.2,lead=t.roster.slice().sort((a,b)=>leadScore(b)-leadScore(a)).slice(0,2).reduce((s2,p)=>s2+(p.yr>=2?1.5:0)+(p.per==="leader"?1.5:0),3);v+=mo+lead+(t.roster.reduce((s2,p)=>s2+(p.rel??60),0)/Math.max(1,t.roster.length)-60)*.3}
  v=clamp(Math.round(v),25,99);CHEMC.v[tid]=v;if(tid===S.user)CHEMC.parts=parts;return v;
}
const chemLabel=v=>v>=85?"Elite":v>=72?"Strong":v>=58?"Solid":v>=45?"Shaky":"Fractured";
const chemEdge=v=>(v-60)*.00012;

// ---------- Mentors ----------
function mentors(){if(!S.ment||S.ment.season!==S.season)S.ment={season:S.season,pairs:[]};const ros=T(S.user).roster;S.ment.pairs=S.ment.pairs.filter(([a,b])=>ros.some(p=>p.id===a)&&ros.some(p=>p.id===b));return S.ment.pairs}
const posG=p=>p.pos==="PG"||p.pos==="SG"?"G":p.pos==="C"?"C":"F";
function mentorOffseason(){
  if(!G25()||!S.ment||S.ment.season!==S.season)return;const out=[];
  for(const [a,b] of S.ment.pairs){const m=PL[a],y=PL[b];if(!m||!y||!T(S.user).roster.includes(y))continue;
    let g=1+(m.ovr>=82&&posG(m)===posG(y)?1:0)+(m.per==="leader"?R31()<.5?1:0:0);if(y.pot!=null)g=Math.min(g,Math.max(0,y.pot-y.ovr));if(g>0){y.ovr+=g;out.push(`${y.n} +${g} (mentored by ${m.n})`)}}
  if(out.length)news(`🤝 Mentorship paid off: ${out.join(", ")}.`);S.ment={season:S.season+1,pairs:[]};
}

// ---------- Homecoming ----------
function regOfTown(town){for(const k in HOMETOWNS)if(HOMETOWNS[k].includes(town))return k;return null}
function homecomers(gm){if(!gm||gm.neutral||gm.h===S.user)return [];const r=homeReg(T(gm.h));return T(S.user).roster.filter(p=>regOfTown(hometown(p))===r)}

// ---------- Academics ----------
function gpa(p){if(p.gpa==null){const h=fhash("gpa"+p.id+p.n)%1000/1000;p.gpa=Math.round((2.35+h*1.45+(p.per==="grinder"||p.per==="leader"?.15:0))*100)/100}return p.gpa}
function semester(label){
  if(!G25())return;const tut=fac("acad")*.06;
  for(const t of S.teams)for(const p of t.roster){const g0=gpa(p);let d=(R31()-.5)*.5+(p.sh?.25:0)+(t.id===S.user?tut:0);p.gpa=clamp(Math.round((g0+d)*100)/100,1.5,4);
    if(t.id===S.user&&p.sh){p.sh=false}
    if(t.id===S.user&&p.gpa<2&&label==="fall"&&!p.acad){p.acad=4+Math.floor(R31()*4);news(`📚 ${p.n} is academically ineligible for ${p.acad} games after a ${p.gpa.toFixed(2)} fall GPA.`);gtoast("📚","Academic ineligibility",`${p.n} out ${p.acad} games`,"#ff7a7a")}}
  if(label==="fall"){const w=T(S.user).roster.filter(p=>!p.acad&&p.gpa<2.3);if(w.length)news(`📚 Academic watch: ${w.map(p=>`${p.n} (${p.gpa.toFixed(2)})`).join(", ")}. Mandatory study hall helps.`)}
}
function apr(tid){const t=T(tid),a=t.roster.reduce((s,p)=>s+gpa(p),0)/Math.max(1,t.roster.length);return clamp(Math.round(905+a*26+(tid===S.user?fac("acad")*4:0)),880,1000)}
function academicAwards(){
  if(!G25())return;const mine=[];
  for(let c=0;c<CONFS.length;c++){const L=S.teams.filter(t=>t.conf===c).flatMap(t=>t.roster.filter(p=>gpa(p)>=3.3&&p.s.g>=10&&p.s.min/60/Math.max(1,p.s.g)>=12));
    L.sort((a,b)=>gpa(b)-gpa(a)).slice(0,10).forEach(p=>{award(p.id,`${S.season} Academic All-${CONFS[c]}`);if(T(S.user).roster.includes(p))mine.push(p.n)})}
  if(mine.length)news(`🎓 Academic All-Conference: ${mine.join(", ")}.`);
}

// ---------- Measurables ----------
function meas(p){const h=fhash("ms"+p.id+p.n),big=p.pos==="C"||p.pos==="PF";const ws=p.ht+((h%9)-1)+(big?1:0),vert=Math.round(25+((p.at&&p.at.ath)||0)*.7+(h>>>5)%9+(p.pos==="PG"||p.pos==="SG"?2:0)),reach=Math.round(p.ht*1.33+(ws-p.ht)*.5);
  return {ws,vert:clamp(vert,22,42),reach,lane:(10.6+((h>>>9)%13)/10+(big?.5:0)).toFixed(2),bench:Math.max(0,Math.round(4+((h>>>13)%12)+(big?5:0)))}}
const ftIn=i=>`${Math.floor(i/12)}'${Math.round(i%12)}"`;
function measHTML(p){const m=meas(p),plus=m.ws-p.ht;
  return `<div class="panel" data-c="blue"><h3>📏 Measurables</h3><div class="kv"><span>Height <b>${ftIn(p.ht)}</b></span><span>Wingspan <b>${ftIn(m.ws)}</b></span><span>Standing reach <b>${ftIn(m.reach)}</b></span><span>Max vertical <b>${m.vert}"</b></span><span>Lane agility <b>${m.lane}s</b></span><span>Bench (185 lb) <b>${m.bench}</b></span></div>
    <p class="sub">${plus>=6?`A ${plus>0?"+":""}${plus}" wingspan-to-height edge. Pro scouts love the length.`:plus<=0?"Short arms for his size. Scouts will notice at the combine.":`Wingspan is ${plus>0?"+":""}${plus}" over his height.`}${m.vert>=37?" Elite leaper.":""}</p></div>`}

// ---------- Player comparison ----------
function cmpHTML(){
  const ros=T(S.user).roster,pool=[...ros.map(p=>p.id),...(S.cmpPool||[])].filter((v,i,a)=>PL[v]&&a.indexOf(v)===i);if(pool.length<2)return "";
  const a=PL[S.cmpA]&&pool.includes(S.cmpA)?S.cmpA:pool[0],b=PL[S.cmpB]&&pool.includes(S.cmpB)&&S.cmpB!==a?S.cmpB:pool.find(x=>x!==a);
  const opt=(sel,id)=>pool.map(x=>{const t=ptTeam(x);return `<option value="${x}" ${x===sel?"selected":""}>${esc(PL[x].n)} · ${PL[x].pos} · ${esc(t?t.abbr:"")}</option>`}).join("");
  const P=[PL[a],PL[b]],pg=(p,k)=>p.s.g?(k==="reb"?(p.s.orb+p.s.drb):p.s[k])/p.s.g:0;
  const rows=[["OVR",p=>p.ovr,0],["Class",p=>clsLabel?clsLabel(p):p.yr,null],["Height",p=>p.ht,0,ftIn],["Wingspan",p=>meas(p).ws,0,ftIn],["Vertical",p=>meas(p).vert,0,v=>v+'"'],["PPG",p=>pg(p,"pts"),1],["RPG",p=>pg(p,"reb"),1],["APG",p=>pg(p,"ast"),1],["FG%",p=>p.s.fga?p.s.fgm/p.s.fga*100:0,1],["3P%",p=>p.s.tpa?p.s.tpm/p.s.tpa*100:0,1],["FT%",p=>p.s.fta?p.s.ftm/p.s.fta*100:0,1],["GPA",p=>gpa(p),2]];
  const AT=[["thr","Shooting"],["ins","Inside"],["pas","Passing"],["hnd","Handle"],["reb","Rebounding"],["pdef","Perimeter D"],["idef","Interior D"],["ath","Athleticism"]];
  const tr=rows.map(([l,f,d,fmt])=>{const v=P.map(f);const show=v.map(x=>fmt?fmt(x):typeof x==="number"?x.toFixed(d):esc(String(x)));const w=d==null?-1:v[0]>v[1]?0:v[1]>v[0]?1:-1;
    return `<tr><td class="${w===0?"cw":""}">${show[0]}</td><th>${l}</th><td class="${w===1?"cw":""}">${show[1]}</td></tr>`}).join("");
  const at=AT.map(([k,l])=>{const v=P.map(p=>p.ovr+((p.at&&p.at[k])||0));return `<tr><td class="${v[0]>v[1]?"cw":""}">${v[0]}</td><th>${l}</th><td class="${v[1]>v[0]?"cw":""}">${v[1]}</td></tr>`}).join("");
  return `<div class="panel" data-c="blue"><h3>⚖️ Compare players</h3><div class="cmp-sel"><select id="cmpA" aria-label="First player">${opt(a,a)}</select><select id="cmpB" aria-label="Second player">${opt(b,b)}</select></div>
    <table class="tbl cmp"><thead><tr><th>${esc(P[0].n.split(" ").slice(-1)[0])}</th><th></th><th>${esc(P[1].n.split(" ").slice(-1)[0])}</th></tr></thead><tbody>${tr}${at}</tbody></table>
    <p class="sub">Tip: open any player in the league and tap “Compare” to add him here.</p></div>`;
}

// ---------- Panels ----------
function lockerExtras31(){
  if(!G25())return "";const ros=T(S.user).roster,ids=captains(),c=chem(S.user),parts=CHEMC.parts||[],pairs=mentors(),cp=contPct(S.user),cr=contRank(S.user);
  const capBtns=ros.slice().sort((a,b)=>leadScore(b)-leadScore(a)).map(p=>`<button class="uchip ${ids.includes(p.id)?"on":""}" data-act="capT" data-id="${p.id}">${ids.includes(p.id)?"Ⓒ ":""}${esc(p.n)} <span class="sub">${clsLabel?clsLabel(p):""}</span></button>`).join("");
  const vets=ros.filter(p=>p.yr>=2&&!pairs.some(x=>x[0]===p.id)),kids=ros.filter(p=>p.yr<=1&&!pairs.some(x=>x[1]===p.id));
  return `<div class="panel" data-c="${c>=72?"good":c>=50?"blue":"red"}"><div class="row" style="justify-content:space-between"><h3>🧪 Team chemistry</h3><span class="tag ${c>=72?"good":c<50?"bad":""}">${c} · ${chemLabel(c)}</span></div>
      <div class="chem-bar" role="img" aria-label="Chemistry ${c} of 100"><i style="width:${c}%"></i></div>
      <div class="kv">${parts.map(([l,v])=>`<span>${esc(l)} <b class="${v>0.5?"up31":v<-0.5?"dn31":""}">${v>=0?"+":""}${v.toFixed(1)}</b></span>`).join("")}</div>
      <p class="sub">Chemistry gives a small edge in close games. It grows with continuity, games played together, good captains and happy players.${cp!=null?` <b>${cp}%</b> of last season's minutes returned (#${cr} nationally).`:""}</p></div>
    <div class="panel"><h3>Ⓒ Team captains <span class="sub">${ids.length}/2</span></h3><p class="sub">${S.capt&&S.capt.auto?"The team voted these two in. Tap to change.":"Your picks."} Captains add chemistry, and seniors and natural leaders add the most.</p><div class="cfilt">${capBtns}</div></div>
    <div class="panel"><h3>🤝 Mentorships <span class="sub">${pairs.length}/3</span></h3>
      ${pairs.length?pairs.map(([a,b],i)=>`<div class="rb-r"><span>${esc(PL[a].n)} → <b>${esc(PL[b].n)}</b>${posG(PL[a])===posG(PL[b])?' <span class="tag good">same position</span>':""}</span><button class="linkbtn" data-act="mentDel" data-k="${i}">Remove</button></div>`).join(""):'<p class="muted">No pairs yet.</p>'}
      ${pairs.length<3&&vets.length&&kids.length?`<div class="cmp-sel"><select id="mentA" aria-label="Mentor">${vets.map(p=>`<option value="${p.id}">${esc(p.n)} · ${p.pos} · ${p.ovr}</option>`).join("")}</select><select id="mentB" aria-label="Mentee">${kids.map(p=>`<option value="${p.id}">${esc(p.n)} · ${p.pos} · ${p.ovr}</option>`).join("")}</select></div><button class="btn ghost" data-act="mentAdd">Pair them</button>`:""}
      <p class="sub">An upperclassman takes a freshman or sophomore under his wing. The young player gets extra development this offseason, more if they play the same position and the mentor is good.</p></div>
    ${acadHTML()}${cmpHTML()}`;
}
function acadHTML(){
  const ros=T(S.user).roster.slice().sort((a,b)=>gpa(a)-gpa(b)),a=apr(S.user);
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>📚 Academics</h3><span class="tag ${a>=960?"good":a<930?"bad":""}">APR ${a}</span></div>
    <div class="tw"><table class="tbl"><thead><tr><th>Player</th><th class="n">GPA</th><th>Status</th><th></th></tr></thead><tbody>${ros.map(p=>{const g=gpa(p);return `<tr><td>${esc(p.n)}</td><td class="n ${g<2.3?"dn31":g>=3.3?"up31":""}">${g.toFixed(2)}</td><td>${p.acad?`<span class="tag bad">Ineligible ${p.acad}g</span>`:g<2.3?'<span class="tag amber">Watch</span>':g>=3.3?'<span class="tag good">Honor roll</span>':"Good standing"}</td><td>${g<2.8&&!p.sh?`<button class="linkbtn nw31" data-act="studyHall" data-id="${p.id}">Study hall</button>`:p.sh?'<span class="sub">Study hall ✓</span>':""}</td></tr>`}).join("")}</tbody></table></div>
    <p class="sub">Grades post at the end of each semester. A fall GPA under 2.00 means sitting out games in January. Study hall lifts grades but players don't love it. APR under 930 draws NCAA attention. The academic center facility helps everyone.</p></div>`;
}

function patch31(){
  const lt=lockerTab;lockerTab=function(){return lt()+lockerExtras31()};
  const ng=newGame;newGame=function(gm,txt){const g=ng(gm,txt);try{if(G25()){for(const id of [g.home,g.away])g.edge[id]+=chemEdge(chem(id));
      if(gm.a===S.user&&homecomers(gm).length)g.edge[S.user]+=.002}}catch(e){}return g};
  const pr=playRound;playRound=function(r){const ph=S.phase,d=S.day,ug=userGame();const x=pr(r);
    try{if(G25()){for(const t of S.teams)for(const p of t.roster)if(p.acad>0){p.acad--;if(!p.acad&&t.id===S.user)news(`📚 ${p.n} is academically eligible again.`)}
      if(ph==="regular"&&d===NC_DAYS-1)semester("fall");
      if(ug&&ph==="regular"){const hc=homecomers(ug);for(const p of hc){p.rel=clamp((p.rel??60)+2,0,100)}if(hc.length)news(`🏡 Homecoming: ${hc.map(p=>p.n).join(", ")} played in front of family and friends at ${T(ug.h).name}.`)}}}catch(e){}return x};
  const ct=setupCT;setupCT=function(){ct();try{academicAwards()}catch(e){}};
  const bo=beginOffseason;beginOffseason=function(){bo();try{if(G25()){mentorOffseason();semester("spring")}}catch(e){}};
  const rp=renderPlayer;renderPlayer=function(){rp();try{const f=findPlayer(S.pv);const el=app.querySelector&&app.querySelector(".phead");if(f&&el&&el.insertAdjacentHTML){
    const mine=T(S.user)&&T(S.user).roster.includes(f.p);el.insertAdjacentHTML("afterend",measHTML(f.p)+(f.live&&!mine&&G25()?`<div class="panel"><button class="btn ghost" data-act="cmpAdd" data-id="${f.p.id}">⚖️ Compare with my players</button> <span class="sub">GPA ${gpa(f.p).toFixed(2)}</span></div>`:""))}}catch(e){}};
  const tp=tabPreseason;tabPreseason=function(){let h=tp();try{if(G25()){const cp=contPct(S.user);h+=`<div class="panel"><p>🧪 <b>Chemistry:</b> ${chem(S.user)} (${chemLabel(chem(S.user))})${cp!=null?` · <b>Continuity:</b> ${cp}% of last season's minutes return (#${contRank(S.user)})`:""} · <b>Captains:</b> ${captains().map(id=>esc(PL[id].n)).join(" and ")}</p></div>`}}catch(e){}return h};
  if(typeof document!=="undefined"&&document.addEventListener)document.addEventListener("change",e=>{const id=e.target&&e.target.id;if(!S)return;if(id==="cmpA"){S.cmpA=+e.target.value;render()}else if(id==="cmpB"){S.cmpB=+e.target.value;render()}});
  Object.assign(ACT,{
    capT(d){const id=+d.id,ids=captains().slice();const i=ids.indexOf(id);if(i>=0)ids.splice(i,1);else{if(ids.length>=2)ids.shift();ids.push(id);const p=PL[id];if(p)p.rel=clamp((p.rel??60)+3,0,100)}S.capt={season:S.season,ids,auto:false}},
    mentAdd(){const a=+val("mentA"),b=+val("mentB");const P=mentors();if(!PL[a]||!PL[b]||P.length>=3)return;P.push([a,b]);PL[b].rel=clamp((PL[b].rel??60)+3,0,100);news(`🤝 ${PL[a].n} will mentor ${PL[b].n} this season.`)},
    mentDel(d){mentors().splice(+d.k,1)},
    studyHall(d){const p=PL[+d.id];if(!p||p.sh)return;p.sh=true;p.rel=clamp((p.rel??60)-3,0,100);news(`📚 ${p.n} is in mandatory study hall this semester.`)},
    cmpAdd(d){const id=+d.id;S.cmpPool=[id,...(S.cmpPool||[]).filter(x=>x!==id)].slice(0,8);S.cmpB=id;S.tab="locker";S.view="hub";S.pv=null;scrollTo(0,0)},
  });
}
