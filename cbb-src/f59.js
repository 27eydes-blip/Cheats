// ===================== LIVING WORLD + COACHING STAFF MOVES =====================
// Every other program has a head coach with a quality rating, a tenure and a seat that heats up when the
// team underperforms its expectations. After each season the carousel spins: coaches get fired, hot
// mid-major coaches move up (opening their old jobs), and your former assistants run programs of their own.
// Good coaches lift a program over the years and bad ones sink it, so blue-bloods can fade and risers can arrive.
// When one of your assistants is hired away, the offseason staff step asks you to pick a replacement.

const R59=()=>Math.random();
function w59(){
  if(!G25())return null;
  if(!S.w59){S.w59={c:{},log:[],ph:{},v:1};}
  const W=S.w59;
  for(const t of S.teams){if(t.id===S.user)continue;if(!W.c[t.id]){const c=coachOf(t),q=clamp(Math.round(3+(R59()+R59()-1)*1.6+(t.pres-2.5)*.3),1,5);W.c[t.id]={n:c.n,q,since:S.season-Math.floor(R59()*9),w:0,l:0,nc:0,heat:0}}}
  return W;
}
const exp59=t=>.38+t.pres*.07;
function seatOf59(t){const W=w59(),c=W&&W.c[t.id];if(!c)return 0;const r=record(t.id),g=r.w+r.l,yrs=S.season-c.since;
  const now=g>=6?r.w/g-exp59(t):0;return clamp(-(c.heat*.6+now*(g>=6?.8:0))+(yrs<2?-.2:0),-.5,.6)}
function newName59(){return `${FIRST[Math.floor(R59()*FIRST.length)]} ${LAST[Math.floor(R59()*LAST.length)]}`}
function setCoach59(t,c){const W=w59();W.c[t.id]=c;t.cn=c.n;t.cp=null}

// Runs at the end of each season, before the offseason starts.
function carousel59(){
  const W=w59();if(!W)return;const N=S.ncaa||{seed:{}},yr=S.season,fired=[],hired=[];
  for(const t of S.teams){if(t.id===S.user)continue;const c=W.c[t.id];const r=record(t.id),g=Math.max(1,r.w+r.l),wp=r.w/g,perf=wp-exp59(t)+(N.seed&&N.seed[t.id]?.06:0)+ncaaWins(t.id)*.03;
    c.w+=r.w;c.l+=r.l;if(N.seed&&N.seed[t.id])c.nc++;if(N.champ===t.id)c.ti=(c.ti||0)+1,c.lt=yr;
    c.heat=c.heat*.45+perf;
    // Coach quality slowly moves the program (recruiting and development follow the coach).
    t.pres=clamp(t.pres+(c.q-(3+(t.pres-2.5)*.3))*.045,presFloor(t),5);
    (W.ph[t.id]=W.ph[t.id]||[]).push(Math.round(t.pres*100)/100);if(W.ph[t.id].length>14)W.ph[t.id].shift();
  }
  (W.ph[S.user]=W.ph[S.user]||[]).push(Math.round(T(S.user).pres*100)/100);if(W.ph[S.user].length>14)W.ph[S.user].shift();
  // Firings and retirements
  for(const t of S.teams){if(t.id===S.user)continue;const c=W.c[t.id],yrs=yr-c.since+1;if(c.lt&&yr-c.lt<4)continue;
    let p=0;if(yrs>=3&&c.heat<-.12)p=.28+(-.12-c.heat)*2.5;else if(yrs>=5&&c.heat<-.07)p=.12;if(t.pres>=3.8)p*=1.2;if(c.nc>=yrs*.6)p*=.4;
    const ret=yrs>=14&&R59()<.12;
    if(ret||R59()<Math.min(.9,p)){fired.push({t:t.id,n:c.n,rec:`${c.w}-${c.l}`,yrs,why:ret?"retired":"fired"})}}
  // Hiring: the best open jobs pick first. Hot coaches at smaller programs move up and open their own job.
  const open=fired.map(f=>f.t),moved=new Set();
  let guard=0;while(open.length&&guard++<200){open.sort((a,b)=>T(b).pres-T(a).pres);const tid=open.shift(),t=T(tid);
    const cand=S.teams.filter(x=>x.id!==S.user&&x.id!==tid&&!open.includes(x.id)&&!moved.has(x.id)&&x.pres<=t.pres-.5&&W.c[x.id]&&W.c[x.id].heat>.06&&yr-W.c[x.id].since>=1)
      .map(x=>[x,W.c[x.id].q+W.c[x.id].heat*4+R59()]).sort((a,b)=>b[1]-a[1]);
    if(cand.length&&R59()<.55){const [x]=cand[0],oc=W.c[x.id];setCoach59(t,{...oc,since:yr+1,w:0,l:0,nc:0,heat:0,prev:x.id});moved.add(x.id);open.push(x.id);
      hired.push({t:tid,n:oc.n,from:`moves up from ${x.name}`,up:true,tree:!!oc.tree});news(`🎠 ${t.name} hired ${oc.n} away from ${x.name}.`);}
    else{const q=clamp(Math.round(2+R59()*2.4+(t.pres>=4?.6:0)),1,5),n=newName59();setCoach59(t,{n,q,since:yr+1,w:0,l:0,nc:0,heat:0});
      hired.push({t:tid,n,from:pick(["top assistant at a power program","NBA assistant","Division II head coach","longtime associate head coach","former player, ex-assistant"])});}
  }
  for(const f of fired){const t=T(f.t);news(`${f.why==="retired"?"👋":"🔥"} ${f.n} ${f.why==="retired"?"retired from":"was fired by"} ${t.name} after ${f.yrs} season${f.yrs===1?"":"s"} (${f.rec}).`);
    if(t.pres>=4&&f.why!=="retired")gtoast("🔥","Coaching carousel",`${t.abbr} fires ${f.n}`,"#ff8a5c")}
  W.log.push({season:yr,fired,hired});if(W.log.length>12)W.log.shift();
}
// After f34 moves your assistant to a head-coaching job, make him that school's real head coach.
function treeHire59(){
  const W=w59(),s=typeof staff==="function"?staff():null;if(!W||!s)return;const yr=S.season;
  for(const e of s.tree){if(e.hc59)continue;e.hc59=1;const t=T(e.to);if(!t)continue;const old=W.c[t.id];
    setCoach59(t,{n:e.n,q:clamp(3+(R59()<.5?1:0),1,5),since:yr+1,w:0,l:0,nc:0,heat:0,tree:1});
    const L=W.log.at(-1);if(L&&L.season===yr){L.hired.push({t:t.id,n:e.n,from:`your ${ROLES[e.role][0].toLowerCase()}`,tree:true});if(old)L.fired.push({t:t.id,n:old.n,rec:`${old.w}-${old.l}`,yrs:yr-old.since+1,why:"replaced"})}
    S.poach59={role:e.role,n:e.n,to:t.id,season:yr}}
}
function treeLine59(t){const W=w59(),c=W&&W.c[t.id];return c&&c.tree?c:null}
// Home card when an assistant has been hired away.
function poachCard59(){
  const P=S.poach59,s=typeof staff==="function"?staff():null;if(!P||!s||s.a[P.role]){if(P&&s&&s.a[P.role])S.poach59=null;return ""}
  const pool=poolFor().c[P.role]||[];
  return `<div class="panel pc59" data-c="good"><span class="eyebrow">🌳 Your coaching tree grows</span><h3>${esc(P.n)} is the new head coach at ${esc(T(P.to).name)}</h3>
    <p class="sub">That leaves your ${esc(ROLES[P.role][0].toLowerCase())} job open. Pick a replacement, or a grad assistant gets promoted before the season.</p>
    <div class="pc59-l">${pool.map((c,i)=>`<button class="pc59-c" data-act="stPick" data-k="${P.role}" data-i="${i}"><b>${esc(c.n)}</b><span class="stars">${stars5(c.r)}</span><span class="sub">${esc(c.from)} · ${M$(salary(c))}/yr</span></button>`).join("")}</div></div>`;
}
// ---- The World page ----
function spark59(a,col){if(!a||a.length<2)return "";const mn=Math.min(...a)-.1,mx=Math.max(...a)+.1,w=70,h=20;const pts=a.map((v,i)=>`${(i*w/(a.length-1)).toFixed(1)},${(h-(v-mn)/(mx-mn)*h).toFixed(1)}`).join(" ");return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linejoin="round"/></svg>`}
function tm59(id){const t=T(id);return `<span class="w59-t">${logo(t,"sm")}<b>${esc(t.name)}</b></span>`}
function world59(){
  const W=w59();if(!W)return `<div class="panel"><p class="muted">The college hoops world page is for your own program.</p></div>`;
  const L=W.log.at(-1),u=S.user;
  const car=L?`<div class="w59-cols"><div><span class="eyebrow">Out</span>${L.fired.length?L.fired.slice().sort((a,b)=>T(b.t).pres-T(a.t).pres).slice(0,8).map(f=>`<div class="w59-r">${tm59(f.t)}<span class="sub">${esc(f.n)} · ${f.rec} · ${f.why==="retired"?"retired":f.why==="replaced"?"replaced":"fired"}</span></div>`).join(""):'<p class="muted">Nobody lost a job.</p>'}</div>
    <div><span class="eyebrow">In</span>${L.hired.length?L.hired.slice().sort((a,b)=>T(b.t).pres-T(a.t).pres).slice(0,8).map(h=>`<div class="w59-r">${tm59(h.t)}<span class="sub">${h.tree?"🌳 ":""}${esc(h.n)} · ${esc(h.from)}</span></div>`).join(""):'<p class="muted">No new hires.</p>'}</div></div>
    <p class="sub">${L.fired.length} job${L.fired.length===1?"":"s"} changed hands after the ${seasonLabel(L.season)} season.</p>`:`<p class="muted">The coaching carousel spins after the season. Check the hot seat below to see who's in trouble.</p>`;
  const seats=S.teams.filter(t=>t.id!==u&&W.c[t.id]&&S.season-W.c[t.id].since>=2).map(t=>[t,seatOf59(t)]).filter(([,s])=>s>.08).sort((a,b)=>b[0].pres-a[0].pres+(b[1]-a[1])*6).slice(0,8);
  const hot=seats.length?seats.map(([t,s])=>{const c=W.c[t.id],r=record(t.id);return `<div class="w59-r">${tm59(t.id)}<span class="sub">${esc(c.n)} · year ${S.season-c.since+1} · ${r.w}-${r.l} this season</span><span class="w59-heat"><i style="width:${Math.round(clamp(s/.5,0,1)*100)}%"></i></span></div>`}).join(""):'<p class="muted">No one is in serious trouble right now.</p>';
  const ph=W.ph,mv=S.teams.filter(t=>ph[t.id]&&ph[t.id].length>=3).map(t=>{const a=ph[t.id],b=a[Math.max(0,a.length-6)];return [t,a.at(-1)-b,a]});
  const rise=mv.slice().sort((a,b)=>b[1]-a[1]).filter(x=>x[1]>.15).slice(0,5),fall=mv.slice().sort((a,b)=>a[1]-b[1]).filter(x=>x[1]<-.15).slice(0,5);
  const mvRow=([t,d,a])=>`<div class="w59-r">${tm59(t.id)}${spark59(a,d>0?"var(--good,#0a8a5c)":"var(--bad,#c0264a)")}<span class="tag ${d>0?"good":"bad"}">${d>0?"▲":"▼"} ${Math.abs(d).toFixed(1)}</span></div>`;
  const pw=S.teams.slice().sort((a,b)=>b.pres-a.pres).slice(0,8);
  const tree=S.teams.filter(t=>W.c[t.id]&&W.c[t.id].tree);
  return `<div class="panel w59" data-c="blue"><h3>🎠 Coaching carousel</h3>${car}</div>
    <div class="panel w59" data-c="bad"><h3>🔥 Hot seat</h3><p class="sub">Coaches whose teams are falling short of what their schools expect.</p>${hot}</div>
    ${tree.length?`<div class="panel w59" data-c="good"><h3>🌳 Your coaching tree, running programs</h3>${tree.map(t=>{const c=W.c[t.id],r=record(t.id);return `<div class="w59-r">${tm59(t.id)}<span class="sub">${esc(c.n)} · ${c.w+r.w}-${c.l+r.l} as head coach${c.nc?` · ${c.nc} NCAA trip${c.nc>1?"s":""}`:""}</span></div>`}).join("")}</div>`:""}
    <div class="panel w59" data-c="amber"><h3>📈 Programs on the move</h3>${mv.length?`<div class="w59-cols"><div><span class="eyebrow">Rising</span>${rise.map(mvRow).join("")||'<p class="muted">Nobody yet.</p>'}</div><div><span class="eyebrow">Falling</span>${fall.map(mvRow).join("")||'<p class="muted">Nobody yet.</p>'}</div></div>`:'<p class="muted">After a few seasons you\'ll see which programs are climbing and which are fading.</p>'}
      <p class="sub">Program strength moves with winning, March runs and the coach in charge. Great coaches build; bad ones sink even blue-bloods.</p></div>
    <div class="panel w59"><h3>👑 Power programs right now</h3>${pw.map((t,i)=>{const c=W.c[t.id];return `<div class="w59-r"><span class="w59-n">${i+1}</span>${tm59(t.id)}<span class="sub">${t.id===u?"You":`${esc(c.n)} · ${"★".repeat(c.q)}`} · year ${t.id===u?"":S.season-c.since+1}</span></div>`}).join("")}</div>`;
}
function pvTree59(g){const u=S.user,o=g.h===u?g.a:g.h;if(o==null)return "";const c=treeLine59(T(o));if(!c)return "";
  return `<div class="pv59"><b>🌳 Family reunion.</b> ${esc(c.n)} used to coach on your staff. Now he runs ${esc(T(o).name)}${c.w+c.l?` (${c.w}-${c.l})`:""}. He knows every one of your sets.</div>`}

function patch59(){
  const bo=beginOffseason;beginOffseason=function(){try{if(G25())carousel59()}catch(e){}const r=bo.apply(this,arguments);try{if(G25())treeHire59()}catch(e){}return r};
  const sh=staffHTML;staffHTML=function(){let p="";try{if(G25())p=poachCard59()}catch(e){}return p+sh.apply(this,arguments)};
  const dh=dashHTML;dashHTML=function(){let p="";try{if(G25()&&S.phase==="offseason")p=poachCard59()}catch(e){}return p+dh.apply(this,arguments)};
  const pv=previewHTML43;previewHTML43=function(){let h=pv();try{if(h&&G25()){const g=userGame(),i=h.indexOf('<div class="pg43-mu">');if(g&&i>0)h=h.slice(0,i)+pvTree59(g)+h.slice(i)}}catch(e){}return h};
  const sp=ACT.stPick;if(sp)ACT.stPick=function(d){const r=sp.apply(this,arguments);try{if(S.poach59&&staff().a[S.poach59.role])S.poach59=null}catch(e){}return r};
}
