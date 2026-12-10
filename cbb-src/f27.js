// ===================== RUNNING A PROGRAM: finances and schedule fatigue =====================
const M$=v=>`${v<0?"-":""}$${Math.abs(v).toFixed(1)}M`;
const tierOf=t=>CONF_TIER[t.conf]??3;
const COST_SCALE=[1,.6,.35,.25],cs=v=>Math.round(v*COST_SCALE[tierOf(T(S.user))]*10)/10,OPS_COST=[17,6.5,2.4,1.1],REF_PRICE=[45,28,16,10],TV_MONEY=[14,6,2,.8],STAFF_COST=[0,1.2,2.5,4],TRAVEL_COST=[.3,.9,1.8],FAC_MONEY=[3,5,8];
function fin(){
  if(!G25())return null;const t=T(S.user),tr=tierOf(t);
  if(!S.fin||S.fin.team!==S.user)S.fin={team:S.user,bal:Math.round(([6,3,1.5,.8][tr]+t.pres*([1,.6,.3,.2][tr]))*10)/10,price:REF_PRICE[tr],staff:0,travel:0,led:{},hist:[],season:S.season};
  const F=S.fin;if(F.season!==S.season){F.season=S.season;F.led={}}return F;
}
const ledAdd=(k,v)=>{const F=fin();if(!F)return;F.led[k]=Math.round(((F.led[k]||0)+v)*100)/100;F.bal=Math.round((F.bal+v)*100)/100};
// How full the gym is at a given ticket price.
function demand(){const t=T(S.user),r=rankOf(S.user);return clamp(.55+crowdOf(t)/15*.35+(r<=25?.1:0)+(r<=10?.05:0),.3,1.15)}
function fillAt(price){const F=fin(),ref=REF_PRICE[tierOf(T(S.user))];return clamp(demand()*Math.pow(ref/price,.6),.15,1)}
const gateAt=price=>T(S.user).cap*fillAt(price)*price/1e6;
function boosterSeason(){const t=T(S.user),r=record(S.user),wf=clamp((r.w-14)/10,.25,2.2),tw=S.ncaa?ncaaWins(S.user):0,champ=S.ncaa&&S.ncaa.champ===S.user;return Math.round((t.pres*.8*wf+tw*.5+(champ?3:0))*10)/10}
function finRound(newRes){
  const F=fin();if(!F)return;const u=S.user;
  for(const r of newRes){if(r.h!==u&&r.a!==u)continue;
    if(r.h===u&&!r.neutral&&r.type==="reg"){const att=typeof attOf==="function"&&G25()?attOf(r,u):Math.round(T(u).cap*fillAt(F.price));ledAdd("tickets",att*F.price/1e6);F.lastAtt=att}
    if(r.type==="ncaa")ledAdd("tourney",1.8);if(r.type==="nit")ledAdd("tourney",.3);if(r.type==="cbi")ledAdd("tourney",.1);
    if(((r.h===u)===(r.hs>r.as))&&rankOf(r.h===u?r.a:r.h)<=15)ledAdd("boosters",.15);
  }
}
function finSeasonEnd(){
  const F=fin();if(!F)return;const t=T(S.user),tr=tierOf(t);
  ledAdd("tv",TV_MONEY[tr]);const b=boosterSeason();ledAdd("boosters",b);
  const ctc=S.ct&&S.ct.br&&S.ct.br[t.conf]&&S.ct.br[t.conf].champ===S.user;if(ctc)ledAdd("tourney",.5);
  ledAdd("ops",-OPS_COST[tr]);ledAdd("staff",-cs(STAFF_COST[F.staff]));ledAdd("travel",-cs(TRAVEL_COST[F.travel]));
  const inc=["tickets","tv","tourney","boosters","guar"].reduce((s,k)=>s+(F.led[k]||0),0),exp=["ops","staff","travel","upgrades"].reduce((s,k)=>s+(F.led[k]||0),0);
  F.hist.unshift({season:S.season,inc:Math.round(inc*10)/10,exp:Math.round(-exp*10)/10,bal:F.bal,led:{...F.led}});F.hist.length=Math.min(F.hist.length,12);
  news(`💵 Budget report: ${M$(inc)} in (${M$(F.led.tickets||0)} tickets, ${M$(F.led.tv||0)} TV, ${M$(F.led.tourney||0)} tournament money, ${M$(F.led.boosters||0)} boosters). Balance: ${M$(F.bal)}.`);
  if(F.bal<0){S.job.sec=clamp(S.job.sec-6,0,100);if(F.staff>0)F.staff--;news("💸 The athletic department is in the red. The AD cut your support staff and isn't happy.")}
}
function finHTML(){
  const F=fin();if(!F)return `<div class="panel"><p class="muted">Finances aren't used in this mode.</p></div>`;const t=T(S.user),tr=tierOf(t),fill=fillAt(F.price);
  const inc=["tickets","tv","tourney","boosters","guar"].reduce((s,k)=>s+(F.led[k]||0),0),exp=["ops","staff","travel","upgrades"].reduce((s,k)=>s+(F.led[k]||0),0);
  const row=(l,v)=>`<tr><td>${l}</td><td class="n ${v<0?"bad":v>0?"good":""}">${M$(v||0)}</td></tr>`;
  return `<div class="panel" data-c="amber"><div class="row" style="justify-content:space-between"><h3>💵 Athletic budget</h3><span class="tag amber">Balance ${M$(F.bal)}</span></div>
    <div class="kv"><div class="chip"><span>This season in</span><b>${M$(inc)}</b></div><div class="chip"><span>This season out</span><b>${M$(-exp)}</b></div><div class="chip"><span>TV deal (${esc(CONFS[t.conf])})</span><b>${M$(TV_MONEY[tr])}/yr</b></div></div>
    <div class="tw"><table class="tbl"><tbody>${row("Ticket sales",F.led.tickets)}${row("TV money (paid at season's end)",F.led.tv)}${row("Tournament payouts",F.led.tourney)}${row("Booster donations",F.led.boosters)}${F.led.guar?row("Guarantee games (net)",F.led.guar):""}${""}${row("Program operations (scholarships, salaries, game days)",F.led.ops)}${row("Support staff",F.led.staff)}${row("Team travel",F.led.travel)}${row("Facility upgrades",F.led.upgrades)}</tbody></table></div>
    <p class="muted" style="font-size:12.5px">TV money and the yearly operations bill (${M$(OPS_COST[tr])}) settle at the end of the season. NCAA Tournament games pay about $1.8M each, so a deep March run is a big payday. Boosters give more after winning seasons and big wins.</p></div>
  <div class="panel" data-c="blue"><h3>🎟️ Ticket prices</h3><div class="row" style="align-items:center"><button class="small-btn" data-act="finPrice" data-v="-5">−$5</button><b class="num" style="font-size:24px">$${F.price}</b><button class="small-btn" data-act="finPrice" data-v="5">+$5</button></div>
    <p>At this price: about <b>${Math.round(fill*100)}%</b> full (${Math.round(t.cap*fill).toLocaleString("en-US")} of ${t.cap.toLocaleString("en-US")}), <b>${M$(gateAt(F.price))}</b> per home game.${fill<.7?" A half-empty gym takes the edge off your home-court advantage.":""}</p></div>
  <div class="panel" data-c="blue"><h3>🧑‍💼 Staff & travel</h3>
    <div class="dp-r"><span><b>Support staff</b> · level ${F.staff}/3<span class="sub"> · more scouting hours (+8/week per level) and better summer development · ${M$(cs(STAFF_COST[F.staff]))}/season</span></span><span class="dp-b"><button class="small-btn" data-act="finStaff" data-v="-1" ${F.staff<=0?"disabled":""}>−</button><button class="small-btn" data-act="finStaff" data-v="1" ${F.staff>=3?"disabled":""}>+ (${M$(cs(STAFF_COST[Math.min(3,F.staff+1)]))}/season)</button></span></div>
    <div class="dp-r"><span><b>Travel budget</b> · level ${F.travel}/2<span class="sub"> · cuts road fatigue · ${M$(cs(TRAVEL_COST[F.travel]))}/season</span></span><span class="dp-b"><button class="small-btn" data-act="finTravel" data-v="-1" ${F.travel<=0?"disabled":""}>−</button><button class="small-btn" data-act="finTravel" data-v="1" ${F.travel>=2?"disabled":""}>+</button></span></div></div>
  <div class="panel" data-c="amber"><h3>🏗️ Facilities</h3><p class="muted" style="font-size:13px">Pay for upgrades with budget money anytime (or with recruiting points in the offseason, as before).</p>
    ${Object.entries(FAC).map(([k,[n,d]])=>{const l=fac(k),c=cs(FAC_MONEY[Math.min(2,l)]);return `<div class="dp-r"><span><b>${esc(n)}</b> · level ${l}/3<span class="sub"> · ${esc(d)}</span></span>${l>=3?'<span class="tag good">Maxed</span>':`<button class="small-btn" data-act="finFac" data-k="${k}" ${F.bal<c?"disabled":""}>Build · ${M$(c)}</button>`}</div>`}).join("")}</div>
  ${F.hist.length?`<div class="panel"><h3>📒 Past seasons</h3><div class="tw"><table class="tbl"><thead><tr><th>Season</th><th class="n">In</th><th class="n">Out</th><th class="n">Balance</th></tr></thead><tbody>${F.hist.map(h=>`<tr><td>${seasonLabel(h.season)}</td><td class="n good">${M$(h.inc)}</td><td class="n bad">${M$(h.exp)}</td><td class="n">${M$(h.bal)}</td></tr>`).join("")}</tbody></table></div></div>`:""}`;
}

// ---------- Schedule fatigue ----------
const regXY=t=>{const r=REGS[homeReg(t)];return r?[r[1],r[2]]:[400,250]};
function fatigueOf(id,day){
  if(S.phase!=="regular"||!S.schedule)return null;const t=T(id),games=[];
  for(let d=day;d>=Math.max(0,day-4);d--){const g=(S.schedule[d]||[]).find(p=>p[0]===id||p[1]===id);if(g)games.push({d,away:g[1]===id&&!g[2],neutral:g[2]>0,h:g[0]})}
  if(!games.length||games[0].d!==day)return null;
  const cur=games[0],why=[];let pen=0,streak=0;
  for(const g of games){if(g.away||g.neutral)streak++;else break}
  if(streak>=2){pen+=.004*Math.min(3,streak-1);why.push(`${streak===2?"2nd":streak===3?"3rd":streak+"th"} straight road game`)}
  if(cur.away||cur.neutral){const [x1,y1]=regXY(t),[x2,y2]=cur.neutral?[x1+420,y1]:regXY(T(cur.h)),dist=Math.hypot(x2-x1,y2-y1);if(dist>300){pen+=.005*Math.min(1.4,dist/450);why.push(cur.neutral?"long trip to a neutral site":"cross-country trip")}}
  const prev=games[1];if(prev){const gap=(dayDate(cur.d)-dayDate(prev.d))/864e5,wd=dayDate(cur.d).getUTCDay();
    if(gap<=2&&(prev.away||prev.neutral)){pen+=.003;why.push(`only ${Math.round(gap)} days' rest after a road game`)}
    else if(wd>=2&&wd<=4&&(prev.away||prev.neutral)){pen+=.002;why.push("midweek game after a road weekend")}}
  if(id===S.user){pen*=(1-.25*fac("travel"))*(1-.2*((S.fin&&S.fin.travel)||0))}
  pen=Math.min(.012,pen);return pen>0?{pen,why}:null;
}
function fatigueLine(gm){
  if(!G25()||!gm||S.phase!=="regular")return "";const a=fatigueOf(gm.h,S.day),b=fatigueOf(gm.a,S.day),dt=dayDate(S.day),wd=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][dt.getUTCDay()],mid=dt.getUTCDay()>=2&&dt.getUTCDay()<=4;
  const s=(id,f)=>f?`<span class="tag ${id===S.user?"bad":"good"}">😮‍💨 ${esc(T(id).abbr)}: ${esc(f.why.join(", "))}</span>`:"";
  return `<div class="fat-l"><span class="tag">${mid?"Midweek":"Weekend"} game · ${wd}</span>${s(gm.h,a)}${s(gm.a,b)}</div>`;
}

function patch27(){
  const pr4=playRound;playRound=function(r){const n0=S.results.length;const x=pr4(r);try{if(G25())finRound(S.results.slice(n0))}catch(e){}return x};
  const bo4=beginOffseason;beginOffseason=function(){try{if(G25())finSeasonEnd()}catch(e){}bo4()};
  const ng1=newGame;newGame=function(gm,txt){const g=ng1(gm,txt);try{if(G25()&&S.phase==="regular"){for(const id of [g.home,g.away]){const f=fatigueOf(id,S.day);if(f)g.edge[id]-=f.pen}
      if(g.home===S.user&&!g.neutral&&S.fin){const fill=fillAt(S.fin.price);if(fill<.7)g.hfa*=.6+.4*fill/.7}}}catch(e){}return g};
  const nc1=nextCard;nextCard=function(){const h=nc1();try{const ug=userGame(),f=fatigueLine(ug);if(f&&h.includes('<div class="gd-chips">'))return h.replace('<div class="gd-chips">',f+'<div class="gd-chips">');return h+f}catch(e){return h}};
  Object.assign(ACT,{
    finPrice(d){const F=fin();if(F)F.price=clamp(F.price+(+d.v),5,150)},
    finStaff(d){const F=fin();if(F)F.staff=clamp(F.staff+(+d.v),0,3)},
    finTravel(d){const F=fin();if(F)F.travel=clamp(F.travel+(+d.v),0,2)},
    finFac(d){const F=fin();if(!F)return;const l=fac(d.k),c=cs(FAC_MONEY[Math.min(2,l)]);if(l>=3||F.bal<c)return;S.fac=S.fac||{};S.fac[d.k]=l+1;ledAdd("upgrades",-c);news(`🏗️ You built a ${FAC[d.k][0].toLowerCase()} upgrade (level ${l+1}).`)},
  });
}
