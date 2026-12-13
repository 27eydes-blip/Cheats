// ===================== FIVE AREAS: HOME · TEAM · RECRUITING · SEASON · PROGRAM =====================
// Every page lives in one of five areas. The bottom bar on phones and the top bar on iPad show the
// same five, and each area remembers the page you were last on. Home leads with the one thing that matters most.

const AREAS41=[
  ["home","🏠","Home",["home","news","weekly","feed","conspiracy","preseason","mp"]],
  ["team","👥","Team",["roster","practice","locker","plan","staff","coach","uniforms"]],
  ["recruit","🎯","Recruiting",["recruit","nil"]],
  ["season","📅","Season",["schedule","standings","top25","bracket","leaders","world"]],
  ["program","🏛️","Program",["history","trophies","records","arena","town","finance","films","tools","settings"]],
];
const SHORT41={world:"Around CBB",home:"Home",news:"News",weekly:"This Week",feed:"Courtside",conspiracy:"Conspiracies",preseason:"Preseason",mp:"My Player",roster:"Roster",practice:"Practice",locker:"Locker room",plan:"Game plan",staff:"Staff",coach:"Coach",uniforms:"Uniforms",recruit:"Recruiting",nil:"NIL",schedule:"Schedule",standings:"Standings",top25:"Rankings",bracket:"Bracket",leaders:"Awards & stats",history:"History",trophies:"Trophy room",records:"Record book",arena:"Arena",town:"Town",finance:"Finances",films:"Films",tools:"Tools",settings:"Settings"};
function areaOf41(t){const a=AREAS41.find(x=>x[3].includes(t));return a?a[0]:"home"}
function visTabs41(){try{return TABS.filter(([k])=>(k!=="bracket"||S.ncaa)&&(k!=="preseason"||(S.phase==="regular"&&!S.results.length))&&(k!=="weekly"||(S.weekly&&S.weekly.season===S.season))&&(k!=="mp"||isMP())&&!(isMP()&&typeof MP_HIDE!=="undefined"&&MP_HIDE.has(k))).map(x=>x[0])}catch(e){return TABS.map(x=>x[0])}}
function areaTabs41(a){const v=new Set(visTabs41());const A=AREAS41.find(x=>x[0]===a);return A?A[3].filter(k=>v.has(k)):[]}

function botbar41(tabs){
  const B=badgeTokens(),un=feedUnread(),cur=areaOf41(S.tab);
  return `<nav class="botbar bb41" aria-label="Main">${AREAS41.map(([k,i,l,ts])=>{const vis=ts.filter(t=>tabs.some(([x])=>x===t));if(!vis.length)return "";
    const dot=vis.some(t=>t!==S.tab&&hasDot(t,B)),badge=k==="home"&&un&&S.tab!=="feed"?`<span class="nbadge">${Math.min(99,un)}</span>`:dotHTML(dot);
    return `<button class="bb ${cur===k?"on":""}" data-act="area41" data-k="${k}" aria-current="${cur===k?"page":"false"}"><span class="bi">${i}${badge}</span>${l}</button>`}).join("")}</nav><div class="bb-space"></div>`;
}
function areaChips41(){
  const a=areaOf41(S.tab),ts=areaTabs41(a);if(ts.length<2)return "";const B=badgeTokens(),un=feedUnread();
  return `<div class="ar41" role="tablist" aria-label="${esc(AREAS41.find(x=>x[0]===a)[2])} pages">${ts.map(k=>`<button class="ar41-c ${S.tab===k?"on":""}" role="tab" aria-selected="${S.tab===k}" data-act="tab" data-t="${k}">${TAB_ICON[k]||""} ${esc(SHORT41[k]||k)}${k==="feed"&&un&&S.tab!=="feed"?` <span class="nbadge">${Math.min(99,un)}</span>`:dotHTML(S.tab!==k&&hasDot(k,B))}</button>`).join("")}</div>`;
}

// ---------- The one thing that matters right now ----------
function focus41(){
  if(!G25())return null;const u=S.user,me=T(u),out=[];
  const add=(pri,icon,title,sub,act,t,tone)=>out.push({pri,icon,title,sub,act,t,tone});
  try{
    const ug=S.phase==="regular"||S.phase==="ctourn"||S.phase==="ncaa"?userGame():null;
    if(ug){const o=ug.h===u?ug.a:ug.h,ro=rankOf(o),riv=rivalryOf(ug.h,ug.a),site=ug.neutral?"vs":ug.h===u?"vs":"at";
      if(S.phase==="ncaa"){const inN=ug.type==="ncaa",N=S.ncaa,ev=(ug.label||"").split(" · ")[0];add(100,"🏀",inN?`March Madness · ${ev}`:ev||"Postseason",inN?`(${N.seed[u]}) vs (${N.seed[o]}) ${T(o).name}. Win or go home.`:`${site} ${T(o).name}. Still playing in March.`,"tab",inN?"bracket":"schedule","hot")}
      else if(S.phase==="ctourn")add(95,"🏆","Conference tournament",`${site} ${T(o).name}. Win and keep playing.`,"tab","schedule","hot");
      else if(riv)add(92,"🔥","Rivalry game",`${site} ${T(o).name} — ${riv}.`,"tab","plan","hot");
      else if(ro<=10)add(90,"📺","Big game",`${site} No. ${ro} ${T(o).name}. A win here gets voters' attention.`,"tab","plan","hot");
      else if(ro<=25)add(80,"⭐","Ranked opponent",`${site} No. ${ro} ${T(o).name}.`,"tab","plan","");}
    const out_=me.roster.filter(p=>p.inj&&starters(me).includes(p));
    if(out_.length)add(70,"🩹",`${out_[0].n} is out`,`Your starting ${out_[0].pos} misses ${out_[0].inj} more game${out_[0].inj===1?"":"s"}. Check your depth chart.`,"tab","roster","amber");
    const sad=me.roster.filter(p=>(p.rel??60)<25).sort((a,b)=>a.rel-b.rel)[0];
    if(sad)add(75,"😤",`${sad.n} is unhappy`,`He's thinking about the transfer portal. A talk could fix it.`,"tab","roster","amber");
    const R=typeof rt==="function"&&S.phase==="regular"?rt():null;
    if(R){const hot=R.pool.filter(c=>c.committed==null&&c.offered&&c.st>=4).map(c=>{const top=rtTop(c);const lead=top[0];return {c,lead,mine:c.int[u]||0}}).filter(x=>x.lead&&+x.lead[0]!==u&&x.lead[1]-x.mine<10).sort((a,b)=>b.c.st-a.c.st)[0];
      if(hot)add(72,"🎯",`Battle for ${hot.c.n}`,`${T(+hot.lead[0]).name} leads for the ${hot.c.st}-star ${hot.c.pos}. You're close.`,"tab","recruit","");}
    if(S.job&&S.job.sec<35)add(85,"🪑","Hot seat",`Job security is ${Math.round(S.job.sec)}. Your AD wants wins.`,"tab","coach","bad");
    if(S.phase==="selection")add(99,"📺","Selection Sunday","Find out if you're dancing.","tab","home","hot");
  }catch(e){}
  const vis=new Set(visTabs41());return out.filter(x=>vis.has(x.t)).sort((a,b)=>b.pri-a.pri)[0]||null;
}
function focusHTML41(){
  const f=focus41();if(!f)return "";
  return `<button class="fx41 ${f.tone}" data-act="${f.act}" data-t="${f.t}"><span class="fx41-i" aria-hidden="true">${f.icon}</span><span class="fx41-t"><small>Right now</small><b>${esc(f.title)}</b><span>${esc(f.sub)}</span></span><span class="fx41-go" aria-hidden="true">›</span></button>`;
}

function patch41(){
  botbarHTML=function(tabs){return botbar41(tabs)};
  const tb=ACT.tab;ACT.tab=d=>{tb(d);S.ar41=S.ar41||{};S.ar41[areaOf41(d.t)]=d.t};
  Object.assign(ACT,{area41(d){const ts=areaTabs41(d.k);if(!ts.length)return;S.ar41=S.ar41||{};
    if(areaOf41(S.tab)===d.k&&S.tab!==ts[0]&&!S.pv){ACT.tab({t:ts[0]});return}   // tapping the current area goes back to its main page
    const t=S.ar41[d.k]&&ts.includes(S.ar41[d.k])?S.ar41[d.k]:ts[0];S.pv=null;ACT.tab({t});if(typeof scrollTo==="function")scrollTo(0,0)}});
  const rh=renderHub;renderHub=function(){rh();try{if(typeof app==="undefined"||!app.querySelector)return;
    const nav=app.querySelector(".navgroups");const chips=areaChips41();if(nav&&chips)nav.insertAdjacentHTML("afterend",chips);
    if(S.tab==="home"){const f=focusHTML41(),hm=app.querySelector(".hubmain");if(f&&hm)hm.insertAdjacentHTML("afterbegin",f)}}catch(e){}};
}
