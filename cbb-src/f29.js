// ===================== CUSTOMIZATION: realism sliders, roster & team editor, custom conferences =====================

// ---------- Realism sliders ----------
const SLIDERS={three:["3-point rate","How often teams shoot threes"],foul:["Foul frequency","How tight the whistle is"],inj:["Injury rate","How often players get hurt"],upset:["Upset frequency","How often underdogs win"],dev:["Development speed","How fast players improve"]};
function slider(k){if(!G25()||!S.sliders)return 1;const v=S.sliders[k];return v==null?1:v}
function slMix(type,R){const s=slider("three");if(s===1)return type;if(s>1&&type!=="three"&&R()<(s-1)*.35)return "three";if(s<1&&type==="three"&&R()<(1-s)*.6)return "mid";return type}
function slUpset(g){
  const s=slider("upset");if(s===1)return;const gap=expMargin(g.home,g.away,g.neutral),fav=gap>=0?g.home:g.away,dog=fav===g.home?g.away:g.home,w=Math.min(1,Math.abs(gap)/10);
  if(s>1){g.edge[fav]-=.006*(s-1)*w;g.edge[dog]+=(Math.random()-.4)*.012*(s-1)}else{g.edge[fav]+=.006*(1-s)*w}
}

// ---------- Hometowns ----------
const HOMETOWNS={pnw:["Seattle, WA","Tacoma, WA","Portland, OR","Spokane, WA","Boise, ID"],west:["Los Angeles, CA","Oakland, CA","San Diego, CA","Sacramento, CA","Las Vegas, NV","Phoenix, AZ"],mtn:["Denver, CO","Salt Lake City, UT","Albuquerque, NM","Colorado Springs, CO"],plains:["Wichita, KS","Omaha, NE","Tulsa, OK","Kansas City, MO","Sioux Falls, SD"],tx:["Houston, TX","Dallas, TX","San Antonio, TX","Austin, TX","Fort Worth, TX"],mw:["Chicago, IL","Indianapolis, IN","Detroit, MI","Milwaukee, WI","Columbus, OH","Minneapolis, MN","Akron, OH"],se:["Atlanta, GA","Memphis, TN","Charlotte, NC","Birmingham, AL","Louisville, KY","New Orleans, LA"],fl:["Miami, FL","Orlando, FL","Jacksonville, FL","Tampa, FL"],ma:["Baltimore, MD","Washington, DC","Philadelphia, PA","Richmond, VA","Newark, NJ"],ne:["New York, NY","Boston, MA","Brooklyn, NY","Hartford, CT","Providence, RI"]};
function hometown(p){if(p.town)return p.town;const ks=Object.keys(HOMETOWNS),h=fhash(p.n+p.id),k=ks[h%ks.length],L=HOMETOWNS[k];return L[(h>>>6)%L.length]}

// ---------- Custom conferences (applied at the start of next season) ----------
function confPlan(){if(!S.confPlan)S.confPlan={moves:{},newC:[]};return S.confPlan}
const BASE_CONFS=CONFS.slice(),BASE_TIERS=CONF_TIER.slice();
// Restores the stock conference list, then applies this save's renames and custom conferences.
function applyConfNames(){
  CONFS.length=0;BASE_CONFS.forEach(c=>CONFS.push(c));CONF_TIER.length=0;BASE_TIERS.forEach(t=>CONF_TIER.push(t));if(!S)return;
  for(const c of (S.customConfs||[]).slice().sort((a,b)=>a.idx-b.idx)){if(CONFS.length===c.idx){CONFS.push(c.name);CONF_TIER.push(c.tier)}}
  for(const [i,n] of Object.entries(S.confNames||{}))if(CONFS[+i]!=null)CONFS[+i]=n;
}
function applyConfPlan(){
  const P=S.confPlan;if(!P)return;const made={};
  for(const c of P.newC){const idx=CONFS.length;CONFS.push(c.name);CONF_TIER.push(c.tier);S.customConfs=(S.customConfs||[]).concat({name:c.name,tier:c.tier,idx});made[c.key]=idx;news(`🏟️ The ${c.name} begins play this season.`)}
  for(const [tid,to] of Object.entries(P.moves)){const t=T(+tid);if(!t)continue;const c=typeof to==="string"&&to.startsWith("new:")?made[to]:+to;if(c==null||CONFS[c]==null)continue;if(t.conf!==c){news(`🔀 ${t.name} moved to the ${CONFS[c]}.`);t.conf=c}}
  S.confPlan={moves:{},newC:[]};
}

// ---------- Settings & editor UI ----------
function settingsHTML(){
  if(!G25())return `<div class="panel"><p class="muted">Settings are for your own dynasty.</p></div>`;S.sliders=S.sliders||{};
  return `<div class="panel" data-c="amber"><h3>🎚️ Realism sliders</h3><p class="muted" style="font-size:13px">Tune the simulation. 1.0 is the default; the range is 0.5 to 1.5. Changes apply from the next game (development speed applies each offseason).</p>
    ${Object.entries(SLIDERS).map(([k,[n,d]])=>{const v=slider(k);return `<div class="dp-r"><span><b>${n}</b><span class="sub"> · ${d}</span></span><span class="mn-c"><button class="small-btn" data-act="slSet" data-k="${k}" data-v="-0.1" ${v<=.5?"disabled":""}>−</button><b class="num">${v.toFixed(1)}</b><button class="small-btn" data-act="slSet" data-k="${k}" data-v="0.1" ${v>=1.5?"disabled":""}>+</button></span></div>`}).join("")}
    <div class="row"><button class="small-btn" data-act="slReset">Reset all to 1.0</button></div></div>
  <div class="panel" data-c="blue"><h3>⚙️ Game options</h3>
    <div class="dp-r"><span><b>Pause simmed games at halftime</b><span class="sub"> · lets you make halftime adjustments when you tap Sim</span></span><button class="uchip ${htSimOn()?"on":""}" data-act="htSimT">${htSimOn()?"On":"Off"}</button></div>
    <div class="dp-r"><span><b>Save &amp; main menu</b><span class="sub"> · your dynasty saves automatically</span></span><button class="uchip" data-act="reset">Main menu</button></div>
    <div class="dp-r"><span><b>Theme</b></span><button class="uchip" data-act="themeT">${themeName()==="ice"?"Ice Cold":"Midnight"}</button></div>
    <div class="dp-r"><span><b>Team colors</b></span><button class="uchip ${themeOn()?"on":""}" data-act="theme">${themeOn()?"On":"Off"}</button></div>
    <div class="dp-r"><span><b>Real school logos</b></span><button class="uchip ${logosOn()?"on":""}" data-act="logosT">${logosOn()?"On":"Off"}</button></div></div>
  ${editorHTML()}`;
}
function editorHTML(){
  const tid=S.edTeam!=null&&T(S.edTeam)?S.edTeam:S.user,t=T(tid),p=S.edP!=null?t.roster.find(x=>x.id===S.edP):null;
  const teamOpts=S.teams.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(x=>`<option value="${x.id}" ${x.id===tid?"selected":""}>${esc(x.name)}</option>`).join("");
  const confOpts=(sel)=>CONFS.map((c,i)=>`<option value="${i}" ${i===sel?"selected":""}>${esc(c)}</option>`).join("");
  const P=confPlan(),pending=Object.keys(P.moves).length+P.newC.length;
  return `<div class="panel" data-c="blue"><h3>✏️ Roster editor</h3>
    <label class="ed-l">Team <select id="edTeam">${teamOpts}</select></label>
    <div class="ed-list">${t.roster.slice().sort((a,b)=>b.ovr-a.ovr).map(x=>`<button class="uchip ${p&&p.id===x.id?"on":""}" data-act="edPick" data-id="${x.id}">#${x.no} ${esc(x.n)} · ${x.ovr}</button>`).join("")}</div>
    ${p?`<div class="ed-form"><label class="ed-l">Name <input id="edName" value="${esc(p.n)}" maxlength="28"></label><label class="ed-l">Number <input id="edNo" type="number" min="0" max="99" value="${p.no}"></label>
      <label class="ed-l">Hometown <input id="edTown" value="${esc(hometown(p))}" maxlength="32"></label><label class="ed-l">Overall <input id="edOvr" type="number" min="40" max="99" value="${p.ovr}"></label>
      <div class="ed-at">${SK.map(k=>`<label class="ed-l">${ATTR_NAME[k]} <input id="edAt-${k}" type="number" min="25" max="99" value="${attrVal(p,k)}"></label>`).join("")}</div>
      <div class="row"><button class="btn" data-act="edSave">Save player</button><button class="btn ghost" data-act="edPick" data-id="">Close</button></div></div>`:'<p class="muted" style="font-size:13px">Pick a player to edit his name, number, hometown and ratings.</p>'}</div>
  <div class="panel" data-c="amber"><h3>🏫 Custom school</h3><p class="muted" style="font-size:13px">Turn any school into your own: new name, abbreviation, colors and logo. It keeps that school's roster and schedule. A conference change takes effect next season.</p>
    <label class="ed-l">School to replace <select id="csTeam">${teamOpts.replace(/ selected/g,"").replace(`value="${tid}"`,`value="${tid}" selected`)}</select></label>
    <div class="ed-form"><label class="ed-l">School name <input id="csName" value="${esc(t.name)}" maxlength="28"></label><label class="ed-l">Abbreviation <input id="csAbbr" value="${esc(t.abbr)}" maxlength="5"></label>
      <label class="ed-l">Primary color <input id="csC1" type="color" value="${t.c1}"></label><label class="ed-l">Secondary color <input id="csC2" type="color" value="${t.c2}"></label>
      <label class="ed-l">Arena <input id="csArena" value="${esc(t.arena||"")}" maxlength="32"></label><label class="ed-l">Conference (next season) <select id="csConf">${confOpts(t.conf)}</select></label>
      <label class="ed-l">Logo image <input id="csLogo" type="file" accept="image/*"></label>${S.csLogoTmp?`<img class="cs-prev" src="${S.csLogoTmp}" alt="New logo preview">`:""}</div>
    <div class="row"><button class="btn" data-act="csSave">Save school</button></div></div>
  <div class="panel" data-c="blue"><h3>🏟️ Custom conferences</h3><p class="muted" style="font-size:13px">Rename a conference now, or build a new one. New conferences and team moves start next season. A conference needs at least 4 teams.</p>
    <div class="ed-form"><label class="ed-l">Conference <select id="ccIdx">${confOpts(T(S.user).conf)}</select></label><label class="ed-l">New name <input id="ccName" maxlength="28"></label></div>
    <div class="row"><button class="small-btn" data-act="ccRename">Rename conference</button></div>
    <div class="ed-form"><label class="ed-l">New conference name <input id="ncName" maxlength="28"></label><label class="ed-l">Level <select id="ncTier">${TIER_NAME.map((n,i)=>`<option value="${i}">${esc(n)}</option>`).join("")}</select></label></div>
    <p class="sub">Teams for the new conference (tap to add or remove, from any conference):</p>
    <label class="ed-l">Browse <select id="ncFrom">${confOpts(S.ncFrom!=null?S.ncFrom:T(S.user).conf)}</select></label>
    <div class="ed-list">${S.teams.filter(x=>x.conf===(S.ncFrom!=null?S.ncFrom:T(S.user).conf)).map(x=>`<button class="uchip ${(S.ncPick||[]).includes(x.id)?"on":""}" data-act="ncToggle" data-id="${x.id}">${esc(x.abbr)}</button>`).join("")}</div>
    <p>${(S.ncPick||[]).length} teams picked: ${(S.ncPick||[]).map(id=>esc(T(id).abbr)).join(", ")||"none"}</p>
    <div class="row"><button class="small-btn" data-act="ncCreate" ${(S.ncPick||[]).length<4?"disabled":""}>Create conference for next season</button></div>
    ${pending?`<p class="tag amber">Pending for next season: ${P.newC.map(c=>esc(c.name)).join(", ")}${P.newC.length?" · ":""}${Object.keys(P.moves).length} team move${Object.keys(P.moves).length===1?"":"s"}</p>`:""}</div>`;
}
const val=id=>{const e=document.getElementById(id);return e?e.value:""};
function edSave(){
  const t=T(S.edTeam!=null?S.edTeam:S.user),p=t&&t.roster.find(x=>x.id===S.edP);if(!p)return;
  const n=val("edName").trim();if(n)p.n=n.slice(0,28);const no=parseInt(val("edNo"));if(!isNaN(no))p.no=clamp(no,0,99);
  const tw=val("edTown").trim();if(tw)p.town=tw.slice(0,32);const o=parseInt(val("edOvr"));if(!isNaN(o))p.ovr=clamp(o,40,99);
  p.at=p.at||{};for(const k of SK){const v=parseInt(val("edAt-"+k));if(isNaN(v))continue;p.at[k]=clamp(v,25,99)-p.ovr-((POS_BASE[p.pos]||{})[k]||0)}
  if(p.pot!=null&&p.pot<p.ovr)p.pot=p.ovr;RK.key=null;news(`✏️ Edited ${p.n} (${t.abbr}).`);
}
function csSave(){
  const t=T(+val("csTeam"));if(!t)return;const nm=val("csName").trim(),ab=val("csAbbr").trim().toUpperCase().replace(/[^A-Z0-9&]/g,"").slice(0,5);
  if(ab&&ab!==t.abbr&&S.teams.some(x=>x.abbr===ab)){news(`✏️ The abbreviation ${ab} is already taken.`);return}
  if(nm)t.name=nm.slice(0,28);if(ab)t.abbr=ab;const c1=val("csC1"),c2=val("csC2");if(/^#[0-9a-f]{6}$/i.test(c1))t.c1=c1;if(/^#[0-9a-f]{6}$/i.test(c2))t.c2=c2;
  const ar=val("csArena").trim();if(ar)t.arena=ar.slice(0,32);
  if(S.csLogoTmp){S.customLogos=S.customLogos||{};S.customLogos[t.id]=S.csLogoTmp;S.csLogoTmp=null}
  const c=parseInt(val("csConf"));if(!isNaN(c)&&c!==t.conf){confPlan().moves[t.id]=c;news(`🔀 ${t.name} will move to the ${CONFS[c]} next season.`)}
  news(`🏫 ${t.name} saved as a custom school.`);RK.key=null;
}
function readLogo(file){
  if(!file||!file.type||!file.type.startsWith("image/"))return;const fr=new FileReader();
  fr.onload=()=>{const img=new Image();img.onload=()=>{const cv=document.createElement("canvas");cv.width=cv.height=128;const x=cv.getContext("2d"),s=Math.min(128/img.width,128/img.height);x.drawImage(img,(128-img.width*s)/2,(128-img.height*s)/2,img.width*s,img.height*s);S.csLogoTmp=cv.toDataURL("image/png");render()};img.src=fr.result};fr.readAsDataURL(file);
}
// Custom logos show wherever team badges and logos do.
function customLogoPass(){
  if(!S||!S.customLogos||!app.querySelectorAll)return;const byAbbr={};for(const [id,u] of Object.entries(S.customLogos)){const t=T(+id);if(t)byAbbr[t.abbr]=u}
  for(const el of app.querySelectorAll(".logo,.badge")){const u=byAbbr[el.textContent.trim()];if(!u||el.dataset.cl)continue;el.dataset.cl=1;el.querySelectorAll(".tlogo").forEach(x=>x.remove());const img=new Image();img.className="tlogo";img.alt="";img.src=u;el.appendChild(img);el.classList.add("hasimg")}
}

function patch29(){
  const r1=render;render=function(){r1();try{customLogoPass()}catch(e){}};
  const ng2=newGame;newGame=function(gm,txt){const g=ng2(gm,txt);try{if(G25())slUpset(g)}catch(e){}return g};
  const ss3=startSeason;startSeason=function(y){try{if(G25())applyConfPlan()}catch(e){}ss3(y)};
  const pk0=ACT.pick;ACT.pick=function(d){const s0=S;S=null;applyConfNames();S=s0;return pk0(d)};
  const lf0=loadFixups;loadFixups=function(){lf0();try{applyConfNames();for(const t of S.teams)for(const p of t.roster)rollPot(p)}catch(e){}};
  const rf=refFoul;refFoul=function(g,d){return rf(g,d)*slider("foul")};
  if(typeof document!=="undefined"&&document.addEventListener)document.addEventListener("change",e=>{const id=e.target&&e.target.id||"";if(!S)return;
    if(id==="edTeam"){S.edTeam=+e.target.value;S.edP=null;render()}
    else if(id==="ncFrom"){S.ncFrom=+e.target.value;render()}
    else if(id==="csLogo"&&e.target.files&&e.target.files[0])readLogo(e.target.files[0]);
    else if(id==="csTeam"){const t=T(+e.target.value);if(t){S.edTeam=t.id;render()}}});
  Object.assign(ACT,{
    slSet(d){S.sliders=S.sliders||{};S.sliders[d.k]=clamp(Math.round((slider(d.k)+(+d.v))*10)/10,.5,1.5)},slReset(){S.sliders={}},
    edPick(d){S.edP=d.id===""?null:+d.id},edSave(){edSave()},csSave(){csSave()},
    ccRename(){const i=parseInt(val("ccIdx")),n=val("ccName").trim();if(isNaN(i)||!n)return;S.confNames=S.confNames||{};S.confNames[i]=n.slice(0,28);CONFS[i]=S.confNames[i];news(`🏟️ Conference renamed: ${CONFS[i]}.`)},
    ncToggle(d){const id=+d.id;S.ncPick=S.ncPick||[];const i=S.ncPick.indexOf(id);if(i>=0)S.ncPick.splice(i,1);else S.ncPick.push(id)},
    ncCreate(){const n=val("ncName").trim(),tier=parseInt(val("ncTier"))||0,L=S.ncPick||[];if(!n||L.length<4)return;
      const P=confPlan(),key="new:"+(P.newC.length+1)+":"+Date.now();P.newC.push({name:n.slice(0,28),tier:clamp(tier,0,3),key});for(const id of L)P.moves[id]=key;
      const left={};for(const id of L){const c=T(id).conf;left[c]=(left[c]||S.teams.filter(t=>t.conf===c).length)-1}const thin=Object.entries(left).filter(([c,n])=>n<4&&n>0);
      news(`🏟️ The ${n} will start next season with ${L.length} teams.${thin.length?` Heads up: ${thin.map(([c])=>CONFS[c]).join(", ")} will be left with fewer than 4 teams.`:""}`);S.ncPick=[]},
  });
}
