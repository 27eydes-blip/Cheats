// ===================== RECRUITING & ROSTER =====================
// Year-round recruiting trail, promises, hidden potential and scouting, summer development plans,
// redshirts and eligibility. Everything here only runs in your own dynasty (never in Head to Head).
const G25=()=>S&&S.phase!=="h2h"&&!S.mp&&S.user!=null;
const r25=()=>Math.random();

// ---------- Hidden potential ----------
const POT_GRADES=[[93,"A+"],[89,"A"],[86,"A-"],[83,"B+"],[80,"B"],[77,"B-"],[74,"C+"],[71,"C"],[67,"C-"],[0,"D"]];
const potGrade=v=>POT_GRADES.find(g=>v>=g[0])[1];
const potIdx=v=>POT_GRADES.findIndex(g=>v>=g[0]);
function rollPot(p){
  if(p.pot!=null)return p;
  const yr=p.yr||0,st=p.st||3,gap=[11,8,4,1][Math.min(3,yr)]+(st-3)*1.5+(r25()-.5)*6,roll=r25();
  p.dev="n";let pot=p.ovr+gap;
  if(yr<=1&&roll<.07){p.dev="late";pot=p.ovr+gap+9}
  else if(yr<=1&&st>=4&&roll<.2){p.dev="bust";pot=p.ovr+Math.floor(r25()*3)}
  p.pot=clamp(Math.round(pot),p.ovr,99);return p;
}
// What you can see: a range of grades that narrows as you scout. 0 = rumors, 1 = scouted, 2 = fully known.
function potView(x,lvl){
  const i=potIdx(x.pot),w=lvl>=2?0:lvl===1?1:2,hi=POT_GRADES[Math.max(0,i-w)][1],lo=POT_GRADES[Math.min(POT_GRADES.length-1,i+w)][1];
  const range=w?`${lo} to ${hi}`:potGrade(x.pot);
  let tag="";if(lvl>=2){if(x.dev==="late")tag="Late bloomer";else if(x.dev==="bust")tag="Bust risk";else if(x.pot-x.ovr>=12)tag="High ceiling";else if(x.pot-x.ovr<=3)tag="What you see is what you get";else tag="Solid upside"}
  else if(lvl===1)tag=x.pot-x.ovr>=10?"Upside looks real":x.pot-x.ovr<=3?"Mostly a finished product":"";
  return {range,tag};
}
const myScout=p=>p.scout!=null?p.scout:(p.seasons25||0)>=1?2:1;

// ---------- Eligibility ----------
function clsLabel(p){
  if(p.grad)return "GR";const base=YRS[Math.min(LASTYR(),p.yr||0)];
  if(!S.el5&&(p.rsUsed||p.medUsed)&&p.yr===3)return "5th SR";
  return (p.rsUsed||p.medUsed?"RS ":"")+base;
}
const eligLeft=p=>Math.max(1,LASTYR()+1-(p.yr||0));
const canRedshirt=p=>G25()&&S.phase==="regular"&&!p.rsUsed&&!p.medUsed&&!p.grad&&(p.yr||0)<=1&&(p.s.g||0)<=4;
function canMedRS(p){
  if(!G25()||p.rsUsed||p.medUsed||p.medRS||!p.injT||!p.injT.season)return false;
  const tg=Math.max(1,gamesPlayed(S.user));return (p.s.g||0)<=Math.max(4,Math.floor(DAYS*.3))&&S.phase!=="offseason";
}

// ---------- Recruiting trail ----------
const RT_COST={call:2,scout:3,unoff:4,off:6};
function rtHours(){return 40+6*fac("rec")+((S.fin&&S.fin.staff)||0)*8}
function rtSlots(){return T(S.user).roster.filter(p=>p.yr>=LASTYR()&&!p.rsNow&&!p.medRS).length}
function rtSuitors(st){
  const pool=S.teams.filter(t=>t.id!==S.user),w=pool.map(t=>[t.id,Math.pow(Math.max(.5,t.pres),st+.5)]),out=[];
  for(let k=0;k<3&&w.length;k++){let tot=w.reduce((s,x)=>s+x[1],0)*r25();let j=0;for(;j<w.length;j++){tot-=w[j][1];if(tot<=0)break}j=Math.min(j,w.length-1);out.push(w[j][0]);w.splice(j,1)}
  return out;
}
function rtNew(){
  const me=T(S.user),pool=[],rep=(S.rtRep||0);let id=1;
  const mk=st=>{const pos=pick(POS),[a,b]=HT[pos];const c={id:id++,pos,st,ar:Math.floor(r25()*ARCH[pos].length),ht:a+Math.floor(r25()*(b-a+1)),ovr:STAR_BASE[st]+Math.floor(r25()*6),n:genName(),yr:0,
    rg:pick(Object.keys(REGS)),sc:0,calls:0,unoff:0,off:0,offered:false,promise:null,committed:null,int:{},touched:0};rollPot(c);
    const base=prospectChance(pos,st);c.int[S.user]=Math.round(clamp(8+base*55+rep*.6+(pipe(c.rg)?8:0)+r25()*10,2,70));
    for(const t of rtSuitors(st))c.int[t]=Math.round(12+T(t).pres*6+r25()*12);return c};
  for(let i=0;i<8;i++)pool.push(mk(5));for(let i=0;i<30;i++)pool.push(mk(4));for(let i=0;i<42;i++)pool.push(mk(3));
  pool.sort((a,b)=>b.st-a.st||b.ovr-a.ovr);pool.forEach((c,i)=>c.rank=i+1);
  S.rt={season:S.season,team:S.user,week:1,hours:rtHours(),pool,log:[],offVisits:0,filter:"all",page:0};
}
function rt(){if(!G25())return null;if(!S.rt||S.rt.season!==S.season||S.rt.team!==S.user){if(S.phase==="offseason")return S.rt||null;rtNew()}return S.rt}
const rtTop=c=>Object.entries(c.int).sort((a,b)=>b[1]-a[1]);
const rtMine=()=>{const R=rt();return R?R.pool.filter(c=>c.committed===S.user):[]};
function rtLog(t){const R=rt();R.log.unshift(t);R.log.length=Math.min(R.log.length,30);news(`🎯 ${t}`)}
// One recruiting week: rivals push, interest drifts, recruits commit (or flip).
function rtWeek(){
  const R=rt();if(!R)return;const u=S.user,slots=rtSlots(),mine=()=>R.pool.filter(c=>c.committed===u).length;
  for(const c of R.pool){
    if(c.touched!==R.week&&c.committed!==u)c.int[u]=Math.max(0,c.int[u]-1.5);
    if(rankOf(u)<=25)c.int[u]=Math.min(100,c.int[u]+.6);
    for(const k in c.int){if(+k===u)continue;c.int[k]=Math.min(100,c.int[k]+1+r25()*3+(T(+k).pres-3)*.8)}
    const top=rtTop(c).filter(([k,v])=>+k!==u||c.offered),[lead,lv]=top[0]||[],second=(top[1]||[0,0])[1];
    if(c.committed==null){
      const ready=R.week>=({3:4,4:6,5:9})[c.st]||R.late;
      if(lead!=null&&ready&&lv>=(R.late?60:75)&&lv-second>=(R.late?4:8)&&r25()<.55){
        if(+lead===u){if(mine()<slots){c.committed=u;rtLog(`${"★".repeat(c.st)} ${c.pos} ${c.n} committed to ${T(u).name}!`)}}
        else{c.committed=+lead;if(c.int[u]>=40)rtLog(`${"★".repeat(c.st)} ${c.pos} ${c.n} picked ${T(+lead).name} over you.`)}
      }
    }else if(c.committed===u){const [rk,rv]=rtTop(c).find(([k])=>+k!==u)||[];if(rv!=null&&rv>c.int[u]+15&&r25()<.04){c.committed=null;rtLog(`${c.n} decommitted from ${T(u).name}. ${T(+rk).name} are surging.`)}}
    else if(c.offered&&c.int[u]>c.int[c.committed]+15&&r25()<.05&&mine()<slots){rtLog(`FLIP! ${c.n} flipped from ${T(c.committed).name} to ${T(u).name}.`);c.committed=u}
    for(const k in c.int)c.int[k]=Math.round(c.int[k]*10)/10;
  }
  R.week++;R.hours=rtHours();
}
function rtAct(id,k){
  const R=rt();if(!R)return;const c=R.pool.find(x=>x.id===+id);if(!c||c.committed!=null&&c.committed!==S.user)return;const cost=RT_COST[k],u=S.user,rep=(S.rtRep||0);
  if(cost&&R.hours<cost)return;
  const bump=(a,b)=>{c.int[u]=Math.min(100,c.int[u]+(a+r25()*(b-a))*(1+fac("rec")*.06)*(1+rep/60));c.touched=R.week};
  if(k==="call"){if(c.calls===R.week)return;c.calls=R.week;bump(4,7)}
  else if(k==="scout"){if(c.sc>=2)return;c.sc++}
  else if(k==="unoff"){if(c.unoff>=2)return;c.unoff++;bump(8,13)}
  else if(k==="off"){if(c.off||R.offVisits>=15)return;c.off=1;R.offVisits++;bump(14,22+(rankOf(u)<=25?4:0))}
  if(cost)R.hours-=cost;
}
function rtOffer(id,pr){
  const R=rt();if(!R)return;const c=R.pool.find(x=>x.id===+id);if(!c||c.offered)return;const rep=(S.rtRep||0),u=S.user;
  c.offered=true;c.int[u]=Math.min(100,c.int[u]+5);
  const P={starter:{t:"Starting spot",b:8},min20:{t:"20+ minutes a game",b:4},min25:{t:"25+ minutes a game",b:6},min30:{t:"30+ minutes a game",b:9},feat:{t:"Featured role",b:7}}[pr];
  if(P){c.promise={k:pr,t:P.t};c.int[u]=Math.min(100,c.int[u]+P.b*(rep<-5?.5:1))}
  R.open=null;
}
// ---------- Promises ----------
function promiseState(p){
  const P=p.promise;if(!P)return null;const me=T(S.user),gp=Math.max(1,gamesPlayed(S.user)),m=q=>q.s.g?q.s.min/60/q.s.g:0;
  const byMin=me.roster.slice().sort((a,b)=>m(b)-m(a)),byFga=me.roster.slice().sort((a,b)=>(b.s.fga/Math.max(1,b.s.g))-(a.s.fga/Math.max(1,a.s.g)));
  let ok=false,txt="";
  if(P.k==="starter"){ok=byMin.indexOf(p)<5&&p.s.g>=gp*.6;txt=`${f1(m(p))} mpg, ${byMin.indexOf(p)+1}${["st","nd","rd"][byMin.indexOf(p)]||"th"} in minutes`}
  else if(P.k==="feat"){ok=byFga.indexOf(p)<3;txt=`${f1(p.s.fga/Math.max(1,p.s.g))} shots a game, ${byFga.indexOf(p)+1}${["st","nd","rd"][byFga.indexOf(p)]||"th"} on the team`}
  else{const need=+P.k.slice(3);ok=m(p)>=need-1;txt=`${f1(m(p))} of ${need} minutes a game`}
  return {ok,txt};
}
function promisesSettle(){
  if(!G25())return;const me=T(S.user);
  for(const p of me.roster){const P=p.promise;if(!P||P.season!==S.season||P.done)continue;const st=promiseState(p);P.done=st.ok?"kept":"broken";
    if(st.ok){S.rtRep=clamp((S.rtRep||0)+3,-20,20);p.rel=clamp((p.rel??60)+10,0,100);news(`🤝 Promise kept: ${p.n} got his ${P.t.toLowerCase()}. Recruits notice.`)}
    else{S.rtRep=clamp((S.rtRep||0)-6,-20,20);p.rel=clamp((p.rel??60)-30,0,100);news(`💔 Promise broken: ${p.n} was promised a ${P.t.toLowerCase()}. He's unhappy, and recruits heard about it.`);
      const R=S.rt;if(R)for(const c of R.pool)if(c.committed==null)c.int[S.user]=Math.max(0,c.int[S.user]-8)}}
}
const repLabel=()=>{const r=S.rtRep||0;return r>=8?"Trusted":r>=2?"Solid":r>-3?"Neutral":r>-9?"Shaky":"Can't be trusted"};

// ---------- Summer development plans ----------
const DEV_FOCUS={shoot:["Shooting",["thr","mid"]],strength:["Strength",["reb","idef","ins"]],handle:["Ball-handling",["hnd","pas"]],post:["Post moves",["ins","reb"]],defense:["Defense",["pdef","idef"]]};
function autoFocus(p){let best="shoot",lo=1e9;for(const [k,[,a]] of Object.entries(DEV_FOCUS)){const v=a.reduce((s,x)=>s+attrVal(p,x),0)/a.length;if(v<lo){lo=v;best=k}}return best}
const planOf=p=>(S.devPlan&&S.devPlan[p.id])||autoFocus(p);
function applyDevPlans(){
  const me=T(S.user),open=new Set(me.openSlots||[]),rows=[],snap=S.offSnap||{};
  me.roster.forEach((p,i)=>{if(open.has(i))return;rollPot(p);const f=planOf(p),[label,attrs]=DEV_FOCUS[f],room=Math.max(0,p.pot-p.ovr),young=(p.yr||0)<=2?1:.6;
    const gains={};for(const k of attrs){const g=Math.round((2+r25()*2+room/8)*young*(p.dev==="bust"?.5:1)*sl25("dev"));p.at=p.at||{};p.at[k]=(p.at[k]||0)+g;gains[k]=g}
    if(room>3&&r25()<.65)p.ovr=Math.min(99,p.ovr+1+(S.fin&&S.fin.staff>=2?1:0));
    const before=snap[p.id]!=null?snap[p.id]:p.ovr;rows.push({pid:p.id,n:p.n,f:label,from:before,to:p.ovr,gains})});
  rows.sort((a,b)=>(b.to-b.from)-(a.to-a.from));
  S.devReport={season:S.season+1,team:S.user,rows,breakouts:rows.filter(r=>r.to-r.from>=8).slice(0,3).map(r=>r.pid)};
}
const sl25=k=>typeof slider==="function"?slider(k):1;

// ---------- Offseason hooks ----------
function preOffseason25(){
  if(!G25())return;promisesSettle();
  S.offSnap={};for(const t of S.teams)for(const p of t.roster)S.offSnap[p.id]=p.ovr;
  S.offYr={};for(const t of S.teams)for(const p of t.roster)S.offYr[p.id]=p.yr;
  // Recruits still on the board decide now.
  const R=S.rt;if(R&&R.team===S.user){R.late=true;for(let i=0;i<2;i++)rtWeek();const u=S.user,slots=rtSlots();
    for(const c of R.pool)if(c.committed==null){const top=rtTop(c).filter(([k])=>+k!==u||c.offered);if(!top.length)continue;const [k,v]=top[0];
      if(+k===u){if(R.pool.filter(x=>x.committed===u).length<slots&&v>=45){c.committed=u;rtLog(`${"★".repeat(c.st)} ${c.n} signed with you on signing day.`)}}else if(v>=40)c.committed=+k}}
}
function postOffseason25(){
  if(!G25())return;const snap=S.offSnap||{},yrs=S.offYr||{};
  for(const t of S.teams)for(const p of t.roster){
    if(snap[p.id]==null){rollPot(p);continue}
    // Redshirts keep their class: they practiced and grew, but didn't burn a year.
    if(p.rsNow||p.medRS){p.yr=Math.max(0,p.yr-1);if(p.rsNow)p.rsUsed=true;if(p.medRS)p.medUsed=true;p.rsNow=false;p.medRS=false}
    p.seasons25=(p.seasons25||0)+1;rollPot(p);
    const before=snap[p.id];if(sl25("dev")!==1)p.ovr=clamp(Math.round(before+(p.ovr-before)*sl25("dev")),40,99);const g=p.ovr-before,oy=yrs[p.id]??0;let after=p.ovr;
    if(p.dev==="late")after=oy===0?before+Math.round(g*.5):oy===1?p.ovr+5:p.ovr;
    else if(p.dev==="bust")after=p.ovr>p.pot?Math.max(before,Math.min(p.ovr,p.pot+1)):p.ovr;
    else if(p.ovr>p.pot+1)after=p.pot+1;
    if(after!==p.ovr)p.ovr=clamp(Math.round(after),40,99);
    if(p.dev==="late"&&oy===1&&p.ovr>p.pot)p.pot=p.ovr;
  }
  // Fill your class from the recruiting trail.
  const R=S.rt,O=S.off;if(R&&O&&O.board&&R.team===S.user){
    for(const c of R.pool.filter(x=>x.committed===S.user)){
      const slot=O.board.find(b=>!b.signed&&b.pos===c.pos)||O.board.find(b=>!b.signed);
      if(!slot){rtLog(`${c.n} couldn't get a scholarship. Your roster was full.`);continue}
      slot.pos=c.pos;slot.signed={pos:c.pos,st:c.st,ar:c.ar,ht:c.ht,ovr:c.ovr,n:c.n,chance:1,cost:0,status:"signed",rg:c.rg,trail:c.id};
    }
    // Recruits who picked other schools show up on those rosters.
    for(const c of R.pool.filter(x=>x.committed!=null&&x.committed!==S.user)){
      const t=T(c.committed),fr=t&&t.roster.filter(p=>p.yr===0&&snap[p.id]==null);if(!fr||!fr.length)continue;
      const p=fr.find(q=>q.pos===c.pos)||fr[0];p.n=c.n;p.pos=c.pos;p.ovr=c.ovr;p.st=c.st;p.ht=c.ht;p.pot=c.pot;p.dev=c.dev;giveArch(p,c.ar)}
    buildPL();
  }
}
function preSigning25(){if(G25()){try{applyDevPlans()}catch(e){}}}
function postSigning25(prevPool){
  if(!G25()||!prevPool)return;const me=T(S.user);
  for(const c of prevPool.filter(x=>x.committed===S.user)){const p=me.roster.find(q=>q.n===c.n&&(q.yr||0)===0);if(!p)continue;
    p.pot=c.pot;p.dev=c.dev;p.scout=c.sc;if(c.promise)p.promise={...c.promise,season:S.season}}
}

// ---------- UI: recruiting tab ----------
function rtHTML(){
  const R=rt();if(!R)return `<div class="panel"><p class="muted">Recruiting opens when your season starts.</p></div>`;
  const u=S.user,slots=rtSlots(),mine=rtMine(),f=R.filter||"all";
  let list=R.pool.filter(c=>f==="all"?c.committed==null:f==="targets"?c.offered&&c.committed==null:f==="mine"?c.committed===u:c.pos===f);
  const per=10,pages=Math.max(1,Math.ceil(list.length/per)),pg=Math.min(R.page||0,pages-1);list=list.slice(pg*per,pg*per+per);
  const ovrTxt=c=>c.sc>=1?`${c.ovr}`:`${c.ovr-4}-${c.ovr+4}`;
  const row=c=>{const top=rtTop(c),mineI=c.int[u]||0,riv=top.find(([k])=>+k!==u)||[null,0],pv=potView(c,c.sc),open=R.open===c.id;
    return `<div class="rt-r ${c.committed===u?"mine":""}"><div class="rt-h"><span class="pface cf">${faceSVG(c.n,null,30)}</span><div class="rt-n"><b>${"★".repeat(c.st)} ${esc(c.n)}</b><span class="sub">No. ${c.rank} · ${c.pos} · ${htStr(c.ht)} · ${esc(ARCH[c.pos][c.ar][0])} · ${esc(REGS[c.rg][0])}</span>
      <span class="sub">OVR ${ovrTxt(c)} · Potential <b>${pv.range}</b>${pv.tag?` · ${pv.tag}`:""}</span>${c.promise?`<span class="tag amber rt-pr">Promised: ${esc(c.promise.t)}</span>`:""}</div>
      ${c.committed!=null?`<span class="tag ${c.committed===u?"good":""}">${c.committed===u?"Committed to you":"Committed: "+esc(T(c.committed).abbr)}</span>`:""}</div>
      <div class="rt-bars"><div class="rt-bar"><span>${esc(T(u).abbr)}</span><i><b style="width:${mineI}%;background:var(--ta,#1d5fb8)"></b></i><em>${Math.round(mineI)}</em></div>${riv[0]!=null?`<div class="rt-bar"><span>${esc(T(+riv[0]).abbr)}</span><i><b style="width:${riv[1]}%;background:${T(+riv[0]).c1}"></b></i><em>${Math.round(riv[1])}</em></div>`:""}</div>
      ${c.committed==null||c.committed===u?`<div class="rt-a">
        <button class="small-btn" data-act="rtAct" data-id="${c.id}" data-k="call" ${R.hours<2||c.calls===R.week?"disabled":""}>📞 Call · 2h</button>
        <button class="small-btn" data-act="rtAct" data-id="${c.id}" data-k="scout" ${R.hours<3||c.sc>=2?"disabled":""}>🔍 Scout · 3h</button>
        <button class="small-btn" data-act="rtAct" data-id="${c.id}" data-k="unoff" ${R.hours<4||c.unoff>=2?"disabled":""}>🚗 Unofficial visit · 4h</button>
        <button class="small-btn" data-act="rtAct" data-id="${c.id}" data-k="off" ${R.hours<6||c.off||R.offVisits>=15?"disabled":""}>✈️ Official visit · 6h</button>
        ${c.offered?'<span class="tag good">Offered</span>':`<button class="small-btn" data-act="rtOpen" data-id="${c.id}">📝 Offer…</button>`}</div>
        ${open?`<div class="rt-a rt-p"><span class="sub">Offer a scholarship with a promise?</span>${[["","No promise"],["starter","Starting spot"],["min25","25+ minutes"],["min30","30+ minutes"],["feat","Featured role"]].map(([k,l])=>`<button class="small-btn" data-act="rtOffer" data-id="${c.id}" data-k="${k}">${l}</button>`).join("")}</div>`:""}`:""}</div>`};
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>🎯 Recruiting trail · Week ${R.week}</h3><span class="tag amber">${R.hours} hours left this week</span></div>
    <div class="kv"><div class="chip"><span>Scholarships open</span><b>${mine.length}/${slots}</b></div><div class="chip"><span>Promise reputation</span><b>${repLabel()}</b></div><div class="chip"><span>Official visits used</span><b>${R.offVisits}/15</b></div></div>
    <p class="muted" style="font-size:13px">You get ${rtHours()} hours a week. Calls (once a week), scouting (narrows a recruit's potential), and visits raise interest. Rival schools are recruiting the same kids every week. A recruit commits once one offering school is clearly ahead. Your open scholarships come from seniors who graduate.</p>
    ${mine.length?`<p><b>Your class:</b> ${mine.map(c=>`${"★".repeat(c.st)} ${esc(c.n)} (${c.pos})`).join(", ")}</p>`:""}
    <div class="cfilt">${[["all","Uncommitted"],["targets","My offers"],["mine","My commits"],...POS.map(p=>[p,p])].map(([k,l])=>`<button class="uchip ${f===k?"on":""}" data-act="rtFilter" data-k="${k}">${l}</button>`).join("")}</div>
    <div class="rt-list">${list.map(row).join("")||'<p class="muted">Nobody here.</p>'}</div>
    ${pages>1?`<div class="row" style="justify-content:center">${Array.from({length:pages},(_,i)=>`<button class="uchip ${i===pg?"on":""}" data-act="rtPage" data-k="${i}">${i+1}</button>`).join("")}</div>`:""}
    ${R.log.length?`<details class="gh-goals"><summary>Recruiting news</summary><div class="news">${R.log.slice(0,12).map(x=>`<div>${esc(x)}</div>`).join("")}</div></details>`:""}</div>`;
}

// ---------- UI: roster additions ----------
function rosterExtras25(){
  if(!G25())return "";const me=T(S.user),gp=gamesPlayed(S.user);me.roster.forEach(rollPot);
  const elig=me.roster.slice().sort((a,b)=>(b.yr||0)-(a.yr||0)||b.ovr-a.ovr).map(p=>{const pv=potView(p,myScout(p));
    const status=p.rsNow?'<span class="tag amber">Redshirting</span>':p.medRS?'<span class="tag amber">Medical redshirt</span>':p.inj?`<span class="tag bad">Out ${p.inj}g</span>`:'<span class="sub">Available</span>';
    const btn=p.rsNow&&S.phase==="regular"&&(p.s.g||0)<=4?`<button class="small-btn" data-act="rsSet" data-id="${p.id}" data-v="0">Undo</button>`:canRedshirt(p)?`<button class="small-btn" data-act="rsSet" data-id="${p.id}" data-v="1">Redshirt</button>`:canMedRS(p)?`<button class="small-btn" data-act="medRS" data-id="${p.id}">Medical redshirt</button>`:"";
    return `<tr><td>${plink(p.id,p.n)}</td><td class="n">${clsLabel(p)}</td><td class="n">${eligLeft(p)}${!p.rsUsed&&!p.medUsed&&!p.grad&&(p.yr||0)<LASTYR()?'<span class="sub"> +RS</span>':""}</td><td class="n">${p.ovr}</td><td class="nw">${pv.range}<span class="sub hm">${pv.tag?" · "+pv.tag:""}</span></td><td>${status}</td><td class="n">${btn}</td></tr>`}).join("");
  const proms=me.roster.filter(p=>p.promise&&p.promise.season===S.season);
  const plans=me.roster.slice().sort((a,b)=>b.ovr-a.ovr).map(p=>`<div class="dp-r"><span>${esc(p.n)} <span class="sub">${p.pos} · ${clsLabel(p)}</span></span><div class="dp-b">${Object.entries(DEV_FOCUS).map(([k,[l]])=>`<button class="uchip ${planOf(p)===k?"on":""}" data-act="devPlan" data-id="${p.id}" data-k="${k}">${l}</button>`).join("")}</div></div>`).join("");
  const D=S.devReport&&S.devReport.team===S.user?S.devReport:null;
  return `<div class="panel" data-c="blue"><h3>🎓 Eligibility & redshirts</h3><div class="tw"><table class="tbl elig"><thead><tr><th>Player</th><th class="n">Class</th><th class="n">Left</th><th class="n">OVR</th><th>Pot.</th><th>Status</th><th></th></tr></thead><tbody>${elig}</tbody></table></div>
      <p class="muted" style="font-size:12.5px">A freshman can redshirt if he's played 4 games or fewer: he practices and develops but keeps his year. A player with a season-ending injury who has played 30% of games or fewer can take a medical redshirt. Players who used a redshirt can return as fifth-year seniors. "+RS" means he still has a redshirt available.</p></div>
    ${proms.length?`<div class="panel" data-c="amber"><h3>🤝 Promises this season</h3>${proms.map(p=>{const s=promiseState(p);return `<div class="dp-r"><span>${esc(p.n)}: <b>${esc(p.promise.t)}</b></span><span class="tag ${s.ok?"good":"bad"}">${s.ok?"On track":"At risk"} · ${esc(s.txt)}</span></div>`}).join("")}<p class="muted" style="font-size:12.5px">Promises are judged at the end of the season. Keep them and recruits trust you more. Break one and that player may transfer.</p></div>`:""}
    <div class="panel" data-c="blue"><h3>🏋️ Summer development plans</h3><p class="muted" style="font-size:13px">Pick one focus for each player. It's applied over the summer, right after signing day, and the biggest gains go to young players with high potential.</p><div class="dp-list">${plans}</div></div>
    ${D?devReportHTML(D):""}`;
}
function devReportHTML(D){
  const top=D.rows.slice(0,8);
  return `<div class="panel" data-c="amber"><h3>📈 Summer development report · ${seasonLabel(D.season)}</h3>${D.breakouts.length?`<p><b>Breakouts:</b> ${D.breakouts.map(id=>{const r=D.rows.find(x=>x.pid===id);return `${esc(r.n)} (+${r.to-r.from})`}).join(", ")}</p>`:'<p class="muted">No big breakouts this summer.</p>'}
    <div class="tw"><table class="tbl"><thead><tr><th>Player</th><th>Focus</th><th class="n">OVR</th><th>Biggest gains</th></tr></thead><tbody>${top.map(r=>`<tr><td>${esc(r.n)}</td><td>${esc(r.f)}</td><td class="n">${r.from} → <b>${r.to}</b></td><td class="sub">${Object.entries(r.gains).map(([k,v])=>`${ATTR_NAME[k]} +${v}`).join(", ")}</td></tr>`).join("")}</tbody></table></div></div>`;
}
function scoutPanel25(p){
  if(!G25()||!p)return "";rollPot(p);const mine=T(S.user).roster.includes(p),pv=potView(p,mine?myScout(p):1);
  return `<div class="panel" data-c="blue"><h3>🔎 Scouting report</h3><p>Hometown: <b>${esc(hometown(p))}</b> · Potential: <b>${pv.range}</b>${pv.tag?` · ${pv.tag}`:""} · Class: <b>${clsLabel(p)}</b> · Seasons left: <b>${eligLeft(p)}</b>${p.injT&&p.inj?` · Injury: <b>${esc(p.injT.n)}</b> (${p.inj} games)`:""}</p>
    ${mine?`<p class="muted" style="font-size:13px">Summer focus: ${DEV_FOCUS[planOf(p)][0]}${p.promise&&p.promise.season===S.season?` · Promised: ${esc(p.promise.t)}`:""}</p>`:""}</div>`;
}

// ---------- Hooks ----------
function patch25(){
  const np0=newPlayer;newPlayer=function(...a){const p=np0(...a);try{rollPot(p)}catch(e){}return p};
  const bo2=beginOffseason;beginOffseason=function(){try{preOffseason25()}catch(e){}bo2();try{postOffseason25()}catch(e){}};
  const fs0=finishSigning;finishSigning=function(){const prev=S.rt&&S.rt.team===S.user?S.rt.pool:null,wasOff=S.phase==="offseason";if(wasOff)preSigning25();fs0();if(wasOff&&S.phase!=="offseason")try{postSigning25(prev)}catch(e){}};
  const pr2=playRound;playRound=function(r){const before=S.phase,d=S.day;const x=pr2(r);try{if(G25()&&rt()&&(before!=="regular"||d%3===2))rtWeek()}catch(e){}return x};
  const tr0=tabRoster;tabRoster=function(){return tr0()+rosterExtras25()};
  const rp1=renderPlayer;renderPlayer=function(){rp1();try{const f=findPlayer(S.pv);const el=app.querySelector&&app.querySelector(".phead");if(f&&f.live&&el&&el.insertAdjacentHTML)el.insertAdjacentHTML("afterend",scoutPanel25(f.p))}catch(e){}};
  const bt2=badgeTokens;badgeTokens=function(){const B=bt2();try{const R=G25()&&S.rt&&S.rt.season===S.season?S.rt:null;if(R&&R.hours>=10&&S.phase!=="offseason")B.recruit="rt-"+R.week}catch(e){}return B};
  // Grad transfers: players who graduated elsewhere with a year of eligibility left.
  const bpo=buildPortal;buildPortal=function(){const out=bpo();try{if(G25()){const pool=S.teams.filter(t=>t.id!==S.user);for(let i=0;i<5;i++){const t=pick(pool),pos=pick(POS),st=r25()<.3?4:3,p=newPlayer(pos,72+Math.floor(r25()*10),LASTYR(),st,null,t);
    p.grad=true;p.rsUsed=true;p.pot=p.ovr+1;p.dev="n";const ppg=f1(8+(p.ovr-70)*.9+r25()*4);out.push({p,from:t.id,line:`Grad transfer · one season left · ${ppg} ppg at ${t.abbr}`,pos,ovr:p.ovr,yr:LASTYR(),st,n:p.n,cost:portalCost(p.ovr),minPres:portalPres(p.ovr),status:"open",grad:true})}out.sort((a,b)=>b.ovr-a.ovr)}}catch(e){}return out};
  Object.assign(ACT,{
    rtAct(d){rtAct(d.id,d.k)},rtOpen(d){const R=rt();if(R)R.open=R.open===+d.id?null:+d.id},rtOffer(d){rtOffer(d.id,d.k)},
    rtFilter(d){const R=rt();if(R){R.filter=d.k;R.page=0}},rtPage(d){const R=rt();if(R)R.page=+d.k},
    rsSet(d){const p=PL[+d.id];if(!p)return;if(d.v==="1"&&canRedshirt(p)){p.rsNow=true;news(`🎓 ${p.n} will redshirt this season.`)}else if(d.v==="0")p.rsNow=false},
    medRS(d){const p=PL[+d.id];if(p&&canMedRS(p)){p.medRS=true;news(`🎓 ${p.n} was granted a medical redshirt. He keeps this year of eligibility.`)}},
    devPlan(d){S.devPlan=S.devPlan||{};S.devPlan[+d.id]=d.k},
  });
}
