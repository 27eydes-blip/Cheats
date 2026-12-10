// ===================== PROGRAM & STAFF =====================
// Assistant coaches, the coaching tree, strength & conditioning, summer camps, fundraisers,
// the preseason conference media poll, the program history chart and Graduation Success Rate.
const ROLES={off:["Offensive coordinator","Small boost to your offense in games"],def:["Defensive coordinator","Small boost to your defense in games"],rec:["Recruiting coordinator","More hours on the recruiting trail"],dev:["Player development","Extra offseason growth for a couple of players"]};
const ROLE_K=Object.keys(ROLES);
const R34=()=>Math.random();
function mkAsst(role,lo,hi){const r=lo+Math.floor(R34()*(hi-lo+1));return {id:Date.now()%1e7+Math.floor(R34()*1e6),n:`${FIRST[Math.floor(R34()*FIRST.length)]} ${LAST[Math.floor(R34()*LAST.length)]}`,role,r,age:30+Math.floor(R34()*25),amb:R34(),yrs:0,from:pickBg()}}
function pickBg(){const L=["former D1 guard","longtime high school coach","ex-NBA assistant","former video coordinator","overseas pro for nine years","former mid-major head coach","grad assistant turned rising star","AAU program director"];return L[Math.floor(R34()*L.length)]}
const salary=a=>Math.round((.12+a.r*.09)*10*COST_SCALE[tierOf(T(S.user))]*10)/100;
function staff(){if(!G25())return null;if(!S.staff){S.staff={a:{},tree:[],pool:null};for(const k of ROLE_K)S.staff.a[k]=mkAsst(k,2,3)}return S.staff}
const aR=k=>{const s=staff(),a=s&&s.a[k];return a?a.r:0};
function poolFor(){const s=staff();if(!s.pool||s.pool.season!==S.season||s.pool.ph!==(S.phase==="offseason")){s.pool={season:S.season,ph:S.phase==="offseason",c:{}};const top=tierOf(T(S.user));for(const k of ROLE_K)s.pool.c[k]=[0,1,2].map(i=>mkAsst(k,Math.max(1,2-top+i),Math.min(5,3+(top===0?1:0)+i)))}return s.pool}
const stars5=r=>"★".repeat(r)+"☆".repeat(5-r);

// Coaching tree: good seasons get your best assistants hired away.
function treeSeason(){
  const s=staff();if(!s)return;const rc=record(S.user),nw=ncaaWins(S.user),hot=rc.w>=24||nw>=2;
  for(const k of ROLE_K){const a=s.a[k];if(!a)continue;a.yrs++;
    const p=(a.r>=4?.18:a.r>=3?.07:.02)+(hot?.12:0)+a.amb*.08;if(R34()>=p)continue;
    const jobs=S.teams.filter(t=>t.id!==S.user&&tierOf(t)>=Math.max(1,tierOf(T(S.user)))&&t.pres<=T(S.user).pres).sort(()=>R34()-.5);const to=jobs[0];if(!to)continue;
    s.tree.push({n:a.n,role:k,to:to.id,season:S.season+1,yrs:a.yrs});s.a[k]=null;news(`🌳 Your ${ROLES[k][0].toLowerCase()} ${a.n} was hired as head coach at ${to.name}. Your coaching tree grows.`);gtoast("🌳","Coaching tree",`${a.n} → ${to.abbr} head coach`,"#7fe0a6");break}
}
function staffFill(){const s=staff();if(!s)return;for(const k of ROLE_K)if(!s.a[k]){s.a[k]=mkAsst(k,1,3);news(`📋 You promoted ${s.a[k].n} to ${ROLES[k][0].toLowerCase()} after the job sat open.`)}}
function staffPay(){const s=staff();if(!s||!S.fin)return;const tot=ROLE_K.reduce((x,k)=>x+(s.a[k]?salary(s.a[k]):0),0);ledAdd("staff",-tot)}
function devStaff(){const r=aR("dev");if(r<3)return;const ros=T(S.user).roster.filter(p=>p.yr<=2&&(p.pot==null||p.ovr<p.pot)).sort(()=>R34()-.5).slice(0,r-2);for(const p of ros)p.ovr++;if(ros.length)news(`📋 Player development work paid off: ${ros.map(p=>p.n).join(", ")} +1.`)}

// Strength & conditioning
const SC={bal:["Balanced","A bit of everything. No real trade-offs."],inj:["Injury prevention","Injuries heal about 25% faster. Slightly less athletic growth."],exp:["Explosiveness","Young players add athleticism in the offseason. A little more injury risk."],cond:["Conditioning","Schedule fatigue hits you 40% less. Less offseason growth."]};
const scFocus=()=>S.sc&&S.sc.season===S.season?S.sc.k:"bal";

// Summer camps (chosen in the offseason for next season)
const CAMPS={none:["No camps","Give the staff a summer off."],youth:["Youth camps","Day camps for local kids. Money and goodwill."],elite:["Elite prospect camp","Top prospects from your region work out for your staff. Costs a little; recruits in your region warm up to you."]};
function campApply(){const C=S.camp;if(!G25()||!C||C.for!==S.season||C.done)return;C.done=true;
  if(C.k==="youth"&&S.fin){const amt=Math.round((.15+T(S.user).pres*.05)*100)/100*COST_SCALE[tierOf(T(S.user))]*2;ledAdd("boosters",Math.round(amt*100)/100);news(`⛺ Summer youth camps raised ${M$(amt)} and filled the gym with future fans.`)}
  if(C.k==="elite"){if(S.fin)ledAdd("ops",-.05);const R=S.rt;if(R&&R.pool){const rg=homeReg(T(S.user));let n=0;for(const c of R.pool)if(c.rg===rg){c.int[S.user]=Math.min(95,(c.int[S.user]||0)+6);n++}news(`⛺ Elite camp: ${n} prospects from your region worked out on campus. They're paying attention now.`)}}}

// Fundraisers: one per season.
const FUND={golf:["⛳","Golf outing","Steady money from the regulars.",.25,.45],gala:["🥂","Black-tie gala","Big donors, big checks, if your program is hot.",.2,1.6],day:["📣","Day of Giving","24-hour online push. Depends on how excited fans are.",.05,1]};
function fundRun(k){if(!G25()||!S.fin)return;if(S.fund&&S.fund.season===S.season)return;const F=FUND[k],sc=COST_SCALE[tierOf(T(S.user))];
  const heat=clamp((rankOf(S.user)<=25?.35:0)+T(S.user).pres*.1+(S.history&&S.history.at(-1)&&S.history.at(-1).team===S.user?(S.history.at(-1).w-15)*.02:0),0,1);
  let amt=(F[3]+(F[4]-F[3])*(k==="golf"?R34():k==="gala"?heat*.8+R34()*.2:heat*.5+R34()*.5))*sc*2;if(k==="gala")amt-=.2*sc;amt=Math.round(amt*100)/100;
  ledAdd("boosters",amt);S.fund={season:S.season,k,amt};news(`${F[0]} ${F[1]}: ${amt>=0?"raised":"lost"} ${M$(Math.abs(amt))}.`)}
function fundHTML(){if(!G25()||!S.fin)return "";const done=S.fund&&S.fund.season===S.season?S.fund:null;
  return `<div class="panel" data-c="amber"><h3>🎗️ Fundraiser ${done?`· ${FUND[done.k][1]}: ${M$(done.amt)}`:""}</h3>${done?`<p class="sub">One fundraiser a season. Next one opens in ${seasonLabel(S.season+1)}.</p>`:`<div class="fund-g">${Object.entries(FUND).map(([k,[i,n,d]])=>`<button class="fund-b" data-act="fundRun" data-k="${k}"><b>${i} ${n}</b><span>${d}</span></button>`).join("")}</div><p class="sub">One a season. Galas need a hot program to pay off. A Day of Giving rides on fan excitement.</p>`}</div>`}

// Preseason conference media poll
function mediaPoll(){
  if(!G25()||!S.pre||S.pre.season!==S.season)return null;if(S.media&&S.media.season===S.season)return S.media;
  const M={season:S.season,c:{}};
  for(let c=0;c<CONFS.length;c++){const ts=S.teams.filter(t=>t.conf===c).map(t=>t.id);if(ts.length<2)continue;const pts={},fpv={},V=Math.min(30,ts.length*2);
    for(let v=0;v<V;v++){const o=ts.map(id=>[id,(S.pre.exp[id]||0)+(S.pre.O[id]||ovr(T(id)))*.15+normal()*1.6]).sort((a,b)=>b[1]-a[1]);o.forEach(([id],i)=>pts[id]=(pts[id]||0)+ts.length-i);fpv[o[0][0]]=(fpv[o[0][0]]||0)+1}
    M.c[c]={order:ts.slice().sort((a,b)=>pts[b]-pts[a]),pts,fpv}}
  S.media=M;const me=M.c[T(S.user).conf];if(me){const i=me.order.indexOf(S.user)+1;news(`🎤 ${CONFS[T(S.user).conf]} media poll: ${T(S.user).name} picked to finish ${ordinal(i)}${me.fpv[S.user]?` (${me.fpv[S.user]} first-place vote${me.fpv[S.user]>1?"s":""})`:""}.`)}return M;
}
function mediaHTML(){const M=mediaPoll();if(!M)return "";const c=T(S.user).conf,P=M.c[c];if(!P)return "";const st=confStandingsOrder(c);
  return `<div class="panel" data-c="blue"><h3>🎤 ${esc(CONFS[c])} preseason media poll</h3><div class="tw"><table class="tbl"><thead><tr><th class="n">Pick</th><th>Team</th><th class="n hm">Points</th>${S.results.length?'<th class="n">Now</th>':""}</tr></thead><tbody>
    ${P.order.map((id,i)=>`<tr class="${id===S.user?"me":""}"><td class="n">${i+1}</td><td>${esc(T(id).name)}${P.fpv[id]?` <span class="sub">(${P.fpv[id]})</span>`:""}</td><td class="n hm">${P.pts[id]}</td>${S.results.length?`<td class="n">${st.indexOf(id)+1}</td>`:""}</tr>`).join("")}</tbody></table></div><p class="sub">Conference media vote at media day. First-place votes in parentheses.</p></div>`}
function confStandingsOrder(c){return S.teams.filter(t=>t.conf===c).map(t=>t.id).sort((a,b)=>{const A=confRec(a),B=confRec(b);return (B.w-B.l)-(A.w-A.l)||B.w-A.w||record(b).w-record(a).w})}
function mediaFinal(){const M=S.media;if(!M||M.season!==S.season)return;const c=T(S.user).conf,P=M.c[c];if(!P)return;const pick=P.order.indexOf(S.user)+1,fin=confStandingsOrder(c).indexOf(S.user)+1;
  news(`🎤 Picked ${ordinal(pick)} in the ${CONFS[c]} preseason poll, finished ${ordinal(fin)}.${fin<pick-2?" Proved the media wrong.":fin>pick+2?" The media saw something you didn't.":""}`);M.fin=fin;M.pick=pick}

// Program history chart
function histChart(){
  const H=(S.history||[]).filter(h=>h.team===S.user).slice(-15);if(H.length<2)return "";const W=620,Hh=200,pad=30,n=H.length,x=i=>pad+i*(W-pad*2)/(n-1),maxW=Math.max(30,...H.map(h=>h.w)),y=w=>Hh-pad-(w/maxW)*(Hh-pad*2);
  const net=H.map(h=>h.net||200),yn=v=>pad+(Math.min(v,150)/150)*(Hh-pad*2);
  const line=(f,arr)=>arr.map((v,i)=>`${i?"L":"M"}${x(i).toFixed(1)} ${f(v).toFixed(1)}`).join(" ");
  return `<div class="panel"><h3>📈 Program trajectory</h3><svg class="hc34" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Wins and NET rank by season">
    ${[10,20,30].filter(v=>v<=maxW).map(v=>`<line x1="${pad}" x2="${W-pad}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="4" y="${y(v)+4}" class="ax">${v}</text>`).join("")}
    <path d="${line(y,H.map(h=>h.w))}" class="wl34"/>${H.map((h,i)=>`<circle cx="${x(i)}" cy="${y(h.w)}" r="${h.champ===S.user?7:4.5}" class="${h.champ===S.user?"ch34":"wd34"}"><title>${seasonLabel(h.season)}: ${h.w}-${h.l}</title></circle>`).join("")}
    <path d="${line(yn,net)}" class="nl34"/>
    ${H.map((h,i)=>i%Math.ceil(n/8)===0||i===n-1?`<text x="${x(i)}" y="${Hh-6}" text-anchor="middle" class="ax">${String(h.season).slice(2)}</text>`:"").join("")}</svg>
    <p class="sub"><span class="lg34 w">●</span> Wins &nbsp; <span class="lg34 n">●</span> NET rank (higher on the chart is better) &nbsp; Big dots are national titles.</p></div>`}

// Graduation Success Rate
function gsrSnap(){if(!G25())return;S.gsrSnap=T(S.user).roster.map(p=>({id:p.id,yr:p.yr,g:typeof gpa==="function"?gpa(p):3}))}
function gsrAfter(){const snap=S.gsrSnap;if(!snap)return;S.gsrSnap=null;const ros=new Set(T(S.user).roster.map(p=>p.id)),G=S.gsr||(S.gsr={grad:0,non:0,ex:0});
  for(const x of snap){if(ros.has(x.id))continue;if(x.yr>=3){x.g>=2?G.grad++:G.non++}else x.g>=2.6?G.ex++:G.non++}}
function gsrHTML(){const G=S.gsr;if(!G||G.grad+G.non===0)return "";const r=Math.round(G.grad/(G.grad+G.non)*100);
  return `<div class="panel"><h3>🎓 Graduation Success Rate · ${r}%</h3><div class="kv"><span>Graduated <b>${G.grad}</b></span><span>Left without a degree <b>${G.non}</b></span><span>Left early in good standing <b>${G.ex}</b></span></div><p class="sub">The NCAA's GSR doesn't count players who leave early in good academic standing (pro careers, transfers). The national average for men's basketball is about 85%.</p></div>`}

// Staff tab
function staffHTML(){
  if(!G25())return `<div class="panel"><p class="muted">Staff is for your own program.</p></div>`;const s=staff(),off=S.phase==="offseason",P=poolFor(),sel=S.stHire;
  const card=k=>{const a=s.a[k];return `<div class="st34"><div class="row" style="justify-content:space-between"><b>${ROLES[k][0]}</b><button class="linkbtn" data-act="stHire" data-k="${k}">${a?"Replace":"Hire"}</button></div>
    ${a?`<div>${esc(a.n)} <span class="stars">${stars5(a.r)}</span></div><div class="sub">${esc(a.from)} · age ${a.age} · ${a.yrs} yr${a.yrs===1?"":"s"} on staff · ${M$(salary(a))}/yr</div>`:'<div class="sub">Open. Hire someone, or you\'ll promote from within before the season.</div>'}
    <div class="sub">${ROLES[k][1]}.</div>
    ${sel===k?`<div class="st-pool">${P.c[k].map((c,i)=>`<button class="uchip" data-act="stPick" data-k="${k}" data-i="${i}">${esc(c.n)} ${stars5(c.r)} · ${M$(salary(c))}</button>`).join("")}</div>`:""}</div>`};
  const tree=s.tree.length?s.tree.map(t=>{const r=record(t.to);return `<div class="rb-r"><span>🌳 ${esc(t.n)} <span class="sub">${ROLES[t.role][0]}, ${t.yrs} yr${t.yrs>1?"s":""}</span></span><span>${esc(T(t.to).name)} <span class="sub">since ${seasonLabel(t.season)} · ${r.w}-${r.l} now</span></span></div>`}).join(""):'<p class="muted">Nobody yet. Win big and other schools will come after your best assistants.</p>';
  const camp=S.camp&&S.camp.for===S.season+1?S.camp.k:null;
  return `<div class="panel" data-c="blue"><h3>📋 Coaching staff</h3><div class="st-g">${ROLE_K.map(card).join("")}</div><p class="sub">Better assistants cost more. Great ones, and especially ambitious ones, get hired away after big seasons.</p></div>
    <div class="panel" data-c="good"><h3>🌳 Coaching tree</h3>${tree}</div>
    <div class="panel"><h3>🏋️ Strength & conditioning</h3><div class="cfilt">${Object.entries(SC).map(([k,[n]])=>`<button class="uchip ${scFocus()===k?"on":""}" data-act="scSet" data-k="${k}">${n}</button>`).join("")}</div><p class="sub">${esc(SC[scFocus()][1])}</p></div>
    <div class="panel"><h3>⛺ Summer camps ${off?"":`<span class="sub">(planned in the offseason)</span>`}</h3>${off?`<div class="cfilt">${Object.entries(CAMPS).map(([k,[n]])=>`<button class="uchip ${camp===k?"on":""}" data-act="campSet" data-k="${k}">${n}</button>`).join("")}</div><p class="sub">${esc(CAMPS[camp||"none"][1])}</p>`:`<p class="sub">${S.camp&&S.camp.for===S.season?`This summer: ${esc(CAMPS[S.camp.k][0])}.`:"No camps last summer."} Pick next summer's camps once the season ends.</p>`}</div>`;
}

function patch34(){
  const pr=playRound;playRound=function(r){const ph=S.phase;const x=pr(r);try{if(G25()&&ph==="regular"&&S.phase!=="regular")mediaFinal()}catch(e){}return x};
  const bo=beginOffseason;beginOffseason=function(){try{if(G25()){treeSeason();staffPay();gsrSnap()}}catch(e){}bo();try{if(G25()){devStaff();if(scFocus()==="exp"){for(const p of T(S.user).roster.filter(p=>p.yr<=1).slice(0,3)){p.at=p.at||{};p.at.ath=(p.at.ath||0)+1}}}}catch(e){}};
  const ss=startSeason;startSeason=function(y){ss(y);try{if(G25()){gsrAfter();staffFill();mediaPoll()}}catch(e){}};
  const rn=rtNew;rtNew=function(){const x=rn.apply(this,arguments);try{campApply()}catch(e){}return x};
  const rh=rtHours;rtHours=function(){return rh()+(G25()?(aR("rec")-3)*3:0)};
  const fo=fatigueOf;fatigueOf=function(id,day){const f=fo(id,day);if(f&&id===S.user&&G25()&&scFocus()==="cond")return {...f,pen:f.pen*.6};return f};
  const ng=newGame;newGame=function(gm,txt){const g=ng(gm,txt);try{if(G25()&&(gm.h===S.user||gm.a===S.user))g.edge[S.user]+=(aR("off")+aR("def")-6)*.0005}catch(e){}return g};
  const fg=finalizeGame;finalizeGame=function(g){const mine=G25()&&(g.home===S.user||g.away===S.user)?T(S.user).roster.filter(p=>!p.inj):[];const r=fg(g);
    try{const f=scFocus();for(const p of mine)if(p.inj>0){if(f==="inj")p.inj=Math.max(1,Math.round(p.inj*.75));else if(f==="exp"&&R34()<.1)p.inj+=1}}catch(e){}return r};
  const ro=renderOff;renderOff=function(){ro();try{if(G25()&&S.off&&S.off.step==="coach"){const h=`<div class="off34">${staffHTML()}</div>`;const b=app.querySelector&&app.querySelector('[data-act="offStep"][data-s="portal"]');const row=b&&(b.closest?b.closest(".row"):null);if(row&&row.insertAdjacentHTML)row.insertAdjacentHTML("beforebegin",h);else if(!app.querySelector)app.innerHTML+=h}}catch(e){}};
  const tp=tabPreseason;tabPreseason=function(){return tp()+mediaHTML()};
  const tst=tabStandings;tabStandings=function(){return tst()+(G25()?mediaHTML():"")};
  const th=tabHistory;tabHistory=function(){return (G25()?histChart():"")+th()+(G25()?gsrHTML():"")};
  const fh=finHTML;finHTML=function(){return fh()+fundHTML()};
  Object.assign(ACT,{
    stHire(d){S.stHire=S.stHire===d.k?null:d.k},
    stPick(d){const s=staff(),c=poolFor().c[d.k][+d.i];if(!c)return;const old=s.a[d.k];s.a[d.k]={...c};poolFor().c[d.k].splice(+d.i,1);S.stHire=null;news(`📋 Hired ${c.n} as ${ROLES[d.k][0].toLowerCase()}${old?`, replacing ${old.n}`:""}.`)},
    scSet(d){S.sc={season:S.season,k:d.k}},
    campSet(d){S.camp={for:S.season+1,k:d.k}},
    fundRun(d){fundRun(d.k)},
  });
}
