// ===================== ROSTER HUB: PLAYER CARDS, QUICK ACTIONS, SUB-TABS =====================
// The roster opens on a card wall you can sort and filter. Tap a card for everything you can do with
// that player. The older roster sections live under sub-tabs so the page isn't one long scroll.

const RS40_SORT=[["ovr","OVR"],["pos","Position"],["yr","Class"],["ppg","Scoring"],["mood","Mood"],["pot","Potential"]];
const POS40=["PG","SG","SF","PF","C"];
function rs40(){if(!S.rs40)S.rs40={s:"ovr",f:"all",v:"cards"};return S.rs40}
const ppg40=p=>p.s&&p.s.g?p.s.pts/p.s.g:0;
const moodC40=r=>r>=65?"good":r>=45?"":r>=25?"amber":"bad";
function tags40(p,me){
  const T_=[],st=starters(me);
  if(p.inj)T_.push(["bad",p.flu37===S.season?`Sick ${p.inj}g`:p.sus36===S.season?"Suspended":`Out ${p.inj}g`]);
  if(p.acad)T_.push(["bad",`Academic ${p.acad}g`]);if(p.rsNow)T_.push(["amber","Redshirt"]);
  if(st.includes(p))T_.push(["good","Starter"]);
  try{if(typeof captains==="function"&&captains().includes(p.id))T_.push(["amber","Captain"])}catch(e){}
  if(p.promise)T_.push(["amber","Promised minutes"]);
  if(p.nt36)T_.push(["",`🌎 ${p.nt36.team.replace(" at the U19 World Cup"," U19")}`]);
  return T_;
}
function card40(p,me){
  relInit(p);const pg=perGame(p),hasS=p.s&&p.s.g>0,nm=p.n.split(" "),last=nm.pop(),first=nm.join(" ");
  let pv="";try{pv=potView(p,myScout(p)).range}catch(e){}
  return `<button class="pc40 ${S.rc40===p.id?"on":""} ${p.inj||p.acad?"out":""}" data-act="rc40" data-id="${p.id}" style="--c1:${me.c1};--c2:${me.c2}" aria-label="${esc(p.n)}, ${p.pos}, ${p.ovr} overall">
    <span class="pc40-bg"></span><span class="pc40-shine"></span>
    <span class="pc40-top"><span class="pc40-ovr"><b>${p.ovr}</b><small>OVR</small></span><span class="pc40-pos">${p.pos}<small>${esc(clsLabel(p))}</small></span></span>
    <span class="pc40-face">${faceSVG(p.n,me,92,{no:p.no,origin:originOf(p)})}</span>
    <span class="pc40-no">${p.no!=null?"#"+p.no:""}</span>
    <span class="pc40-nm"><small>${esc(first)}</small><b>${esc(last)}</b></span>
    <span class="pc40-st">${hasS?`<span><b>${pg.ppg.toFixed(1)}</b>PPG</span><span><b>${pg.rpg.toFixed(1)}</b>RPG</span><span><b>${pg.apg.toFixed(1)}</b>APG</span>`:`<span><b>${htStr(p.ht)}</b>HT</span><span><b>${esc(pv||"–")}</b>POT</span>`}</span>
    <span class="pc40-ft"><i class="pc40-mood ${moodC40(p.rel)}" title="${esc(relLabel(p.rel))}"></i>${esc(relLabel(p.rel))}${tags40(p,me).slice(0,2).map(([c,t])=>`<span class="tag ${c}">${esc(t)}</span>`).join("")}</span>
  </button>`;
}
function sheet40(p,me){
  const st=starters(me).includes(p),capt=(typeof captains==="function"?captains():[]).includes(p.id),left=talksLeft(),tg=typeof tgtMin==="function"?tgtMin(p):null,dp=typeof planOf==="function"?planOf(p):null;
  const pg=perGame(p),gp=p.s&&p.s.g;let gpa_="";try{gpa_=gpa(p).toFixed(2)}catch(e){}
  const btn=(act,label,extra="",dis=false)=>`<button class="btn ghost small40" data-act="${act}" data-id="${p.id}" ${extra} ${dis?"disabled":""}>${label}</button>`;
  return `<div class="sh40" role="dialog" aria-label="${esc(p.n)}"><div class="sh40-in panel" style="--c1:${me.c1};--c2:${me.c2}">
    <div class="sh40-h"><span class="pface sh40-f">${faceSVG(p.n,me,56,{no:p.no,origin:originOf(p)})}</span><div style="min-width:0"><b>${esc(p.n)}</b><span class="sub">${p.pos} · ${esc(clsLabel(p))} · ${htStr(p.ht)} · ${p.ovr} OVR${gp?` · ${pg.ppg.toFixed(1)} ppg`:""}</span><span class="sub">${esc(PERS[p.per]?PERS[p.per][0]:"")} · ${esc(relLabel(p.rel))}${gpa_?` · GPA ${gpa_}`:""}</span></div><button class="btn ghost" data-act="rc40x" aria-label="Close">✕</button></div>
    <div class="sh40-g"><span class="eyebrow">Role</span><div class="row">
      ${btn("mkStart40",st?"Starting at "+p.pos:"Make starter","",st||!!p.inj)}${btn("capT",capt?"Remove captain":"Make captain")}${btn("player","Full profile")}${btn("cmpAdd","Compare")}</div>
      ${tg!=null?`<div class="row sh40-min"><span>Target minutes <b>${tg}</b></span>${btn("minAdj","−4",'data-v="-4"')}${btn("minAdj","+4",'data-v="4"')}</div>`:""}</div>
    <div class="sh40-g"><span class="eyebrow">Talk to him · ${left} talk${left===1?"":"s"} left before next game</span><div class="row">
      ${btn("talk","👏 Praise",'data-k="praise"',left<1)}${btn("talk","🔥 Challenge",'data-k="challenge"',left<1)}${btn("talk","⏱️ Promise minutes",'data-k="promise"',left<1||!!p.promise)}</div></div>
    <div class="sh40-g"><span class="eyebrow">Eligibility & school</span><div class="row">
      ${canRedshirt(p)?btn("rsSet","Redshirt this season",'data-v="1"'):p.rsNow?btn("rsSet","Remove redshirt",'data-v="0"'):""}${typeof canMedRS==="function"&&canMedRS(p)?btn("medRS","Medical redshirt"):""}
      ${gpa_&&+gpa_<2.6&&!p.sh?btn("studyHall","Study hall"):""}${p.sh?'<span class="sub">In study hall</span>':""}${!canRedshirt(p)&&!p.rsNow&&!(gpa_&&+gpa_<2.6)?'<span class="sub">Nothing to change here right now.</span>':""}</div></div>
    ${dp!=null&&typeof DEV_FOCUS!=="undefined"?`<div class="sh40-g"><span class="eyebrow">Summer focus</span><div class="row">${Object.entries(DEV_FOCUS).map(([k,[l]])=>`<button class="uchip ${dp===k?"on":""}" data-act="devPlan" data-id="${p.id}" data-k="${k}">${esc(l)}</button>`).join("")}</div></div>`:""}
  </div></div>`;
}
function hub40(){
  const me=T(S.user),R=rs40(),u=S.user;let list=me.roster.slice();
  if(R.f!=="all")list=list.filter(p=>p.pos===R.f);
  const key={ovr:p=>-p.ovr,pos:p=>POS40.indexOf(p.pos)*100-p.ovr,yr:p=>-(p.yr||0)*100-p.ovr,ppg:p=>-ppg40(p),mood:p=>-(p.rel??60),pot:p=>-(p.pot||p.ovr)}[R.s]||(p=>-p.ovr);
  list.sort((a,b)=>key(a)-key(b));
  const ch=typeof chem==="function"?chem(u):null,hap=Math.round(me.roster.reduce((s,p)=>s+(p.rel??60),0)/Math.max(1,me.roster.length));
  const cnt=POS40.map(q=>[q,me.roster.filter(p=>p.pos===q).length]);
  const sel=S.rc40!=null?me.roster.find(p=>p.id===S.rc40):null;
  return `<div class="panel rh40"><div class="rh40-h"><div><span class="eyebrow">${esc(me.name)} · ${seasonLabel(S.season)}</span><h3>Your roster</h3></div>
      <div class="rh40-k"><span><small>Team OVR</small><b>${ovr(me)}</b></span>${ch!=null?`<span><small>Chemistry</small><b>${ch}</b></span>`:""}<span><small>Happiness</small><b>${hap}</b></span><span><small>Players</small><b>${me.roster.length}</b></span></div></div>
    <div class="rh40-bal">${cnt.map(([q,n])=>`<span class="${n<2?"thin":""}"><b>${q}</b> ${n}</span>`).join("")}</div>
    <div class="rh40-c"><div class="aggr pt38">${RS40_SORT.map(([k,l])=>`<button class="tab ${R.s===k?"on":""}" data-act="rs40s" data-k="${k}">${l}</button>`).join("")}</div>
      <div class="aggr pt38">${["all",...POS40].map(k=>`<button class="tab ${R.f===k?"on":""}" data-act="rs40f" data-k="${k}">${k==="all"?"All":k}</button>`).join("")}</div></div>
    <div class="pc40-grid">${list.map(p=>card40(p,me)).join("")}</div>
    <p class="sub">Tap a player for quick moves: starting role, captain, minutes, talks, redshirts and summer plans.</p></div>${sel?sheet40(sel,me):""}`;
}
// Split the older roster page into sub-tabs by section title.
const RV40=[["cards","Players"],["depth","Depth chart"],["dev","Development"],["elig","Eligibility"],["more","More"]];
function sec40(title){const t=title.toLowerCase();if(/rotation|depth|minutes plan|closing/.test(t))return "depth";if(/summer|development|mentor|camp/.test(t))return "dev";if(/eligib|redshirt|academic|study/.test(t))return "elig";return "more"}
function split40(h){const out=[];let i=0;const re=/<(div|details)\b[^>]*>/g;
  while(i<h.length){re.lastIndex=i;const m=re.exec(h);if(!m){out.push(["",h.slice(i)]);break}if(m.index>i)out.push(["",h.slice(i,m.index)]);const e=divEnd39(h,m.index),blk=h.slice(m.index,e);const t=(blk.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)||blk.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)||[,""])[1].replace(/<[^>]+>/g,"");out.push([t,blk]);i=e}
  return out}
function roster40(h){
  const R=rs40(),parts=split40(h),by={depth:[],dev:[],elig:[],more:[]};for(const [t,b] of parts){if(!b.trim())continue;by[t?sec40(t):"more"].push(b)}
  if(R.v!=="cards"&&!by[R.v].length)R.v="cards";
  const nav=`<div class="aggr pt38 rv40">${RV40.filter(([k])=>k==="cards"||by[k].length).map(([k,l])=>`<button class="tab ${R.v===k?"on":""}" data-act="rv40" data-k="${k}">${l}</button>`).join("")}</div>`;
  if(R.v==="cards")return nav+hub40();
  const body=by[R.v].join("");return nav+(body||`<div class="panel"><p class="muted">Nothing here right now.</p></div>`);
}

// Collapse the settings buttons at the bottom of every page into one tidy row.
let FIT40={k:"",f:0};
function fit40(){try{const n=app.querySelector(".tb-name");if(!n||!n.clientWidth)return;const k=n.textContent+"|"+innerWidth+"|"+(document.fonts?document.fonts.status:"");
  if(FIT40.k===k){if(FIT40.f)n.style.setProperty("font-size",FIT40.f+"px","important");return}
  const r=document.createRange();r.selectNodeContents(n);const tw=()=>r.getBoundingClientRect().width;let f=parseFloat(getComputedStyle(n).fontSize),k2=0,ch=false;
  while(tw()>n.clientWidth-2&&f>16&&k2++<24){f-=1;ch=true;n.style.setProperty("font-size",f+"px","important")}FIT40={k,f:ch?f:0}}catch(e){}}
function foot40(){
  if(typeof app==="undefined"||!app.querySelector)return;const b=app.querySelector('[data-act="reset"]');if(!b)return;const row=b.parentElement;if(!row||row.closest(".ft40"))return;
  const d=document.createElement("details");d.className="ft40";if(S.confirmReset||S.ft40)d.open=true;d.innerHTML='<summary data-act="ft40">⚙️ Save, theme &amp; display options</summary>';row.parentNode.insertBefore(d,row);d.appendChild(row);
}
// A broadcast-style stat strip under the player header.
function strip40(p){
  const s=p.s;if(!s||!s.g)return "";const g=s.g,pc=(a,b)=>b?Math.round(a/b*1000)/10+"%":"–";
  const it=[["PPG",(s.pts/g).toFixed(1)],["RPG",((s.orb+s.drb)/g).toFixed(1)],["APG",(s.ast/g).toFixed(1)],["FG",pc(s.fgm,s.fga)],["3PT",pc(s.tpm,s.tpa)],["MIN",(s.min/60/g).toFixed(1)]];
  return `<div class="ps40" aria-label="Season averages">${it.map(([l,v])=>`<span><b>${v}</b><small>${l}</small></span>`).join("")}<em>${g} games</em></div>`;
}
function patch40(){
  const tr=tabRoster;tabRoster=function(){const h=tr();try{if(G25())return roster40(h)}catch(e){}return h};
  const rp=renderPlayer;renderPlayer=function(){rp();try{const f=findPlayer(S.pv),el=app.querySelector&&app.querySelector(".phead");if(f&&f.live&&el&&el.insertAdjacentHTML){const x=strip40(f.p);if(x)el.insertAdjacentHTML("beforeend",x)}}catch(e){}};
  const rh=renderHub;renderHub=function(){rh();if(typeof app!=="undefined"&&app.querySelector){fit40();if(document.fonts&&document.fonts.status!=="loaded")document.fonts.ready.then(fit40)}};
  Object.assign(ACT,{
    ft40(){S.ft40=!S.ft40},
    rs40s(d){rs40().s=d.k},rs40f(d){rs40().f=d.k},rv40(d){rs40().v=d.k;S.rc40=null},
    rc40(d){S.rc40=S.rc40===+d.id?null:+d.id},rc40x(){S.rc40=null},
    mkStart40(d){const me=T(S.user),p=PL[+d.id];if(!p||p.inj)return;const list=depthOf(me,p.pos).map(x=>x.id).filter(x=>x!==p.id);list.unshift(p.id);me.depth=me.depth||{};me.depth[p.pos]=list;news(`📋 ${p.n} moves into the starting lineup at ${p.pos}.`)},
  });
}
