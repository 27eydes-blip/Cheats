// ===================== RECRUITING BATTLES & COMMITMENT REVEALS =====================
// Every kid you offer becomes a head-to-head fight with named rival coaches. You can see who leads, who's
// gaining and by how much. When a recruit you chased decides, it's a hat ceremony: the hats, the pick, the
// fan reaction, and when you lose a kid you poured visits into, it stings.

const FANH42=["@HoopsHeadHank","@CourtsideCarla","@BleedBlue_Bri","@RecruitRat","@TopTimeTony","@StudentSectionSam","@BracketBecky","@PortalPete","@OldGymOscar","@PaintedFaceFaye"];
const rkSafe42=id=>{try{return rankOf(id)}catch(e){return 99}};
function snap42(R){for(const c of R.pool){if(c.committed!=null)continue;const top=rtTop(c);c.p42={u:c.int[S.user]||0,l:top[0]?[+top[0][0],top[0][1]]:null}}}
function invest42(c){return (c.off?3:0)+(c.unoff||0)*1.5+(c.calls?1:0)+(c.offered?2:0)+(c.promise?1:0)}
function after42(R,before){
  const u=S.user;S.cm42=S.cm42||[];
  for(const c of R.pool){
    const was=before.get(c.id);if(was===c.committed||c.committed==null)continue;
    const chased=c.offered||(c.touched!=null&&(c.int[u]||0)>=45&&c.st>=4);if(!chased)continue;
    const top=rtTop(c).map(([k,v])=>[+k,v]);let three=top.slice(0,3).map(x=>x[0]);if(!three.includes(c.committed))three=[c.committed,...three.slice(0,2)];if(!three.includes(u)&&c.committed!==u)three[2]=u;
    S.cm42.push({id:c.id,n:c.n,st:c.st,pos:c.pos,rank:c.rank,ht:c.ht,to:c.committed,won:c.committed===u,flip:was!=null,from:was,three:three.sort(()=>Math.random()-.5),inv:invest42(c),wk:R.week});
  }
  if(S.cm42.length>6)S.cm42=S.cm42.slice(-6);
}
function fanLines42(x){
  const me=T(S.user),to=T(x.to),h=()=>FANH42[Math.floor(Math.random()*FANH42.length)],stars="★".repeat(x.st);
  if(x.won)return x.st>=4?[`${h()}: ${stars} ${x.n.split(" ").pop().toUpperCase()} IS HOME. Book the parade.`,`${h()}: ${S.coach&&S.coach.name?`Coach ${S.coach.name}`:"Our coach"} just won a recruiting war. ${me.abbr} is BACK.`,`${h()}: Bought his jersey before he even finished the speech.`]
    :[`${h()}: Love this get. Under-the-radar ${x.pos} who fits exactly what we do.`,`${h()}: ${x.n} is gonna be a 4-year guy. Mark it.`];
  return x.inv>=5?[`${h()}: We had him on campus and STILL lost him to ${to.name}?? Unreal.`,`${h()}: ${coachOf(to).n} out-recruited us. Somebody check the NIL budget.`,`${h()}: On to the next one. Painful though.`]
    :[`${h()}: Didn't feel like we were ever really in it for ${x.n}.`,`${h()}: Congrats to ${to.abbr}. Plenty of fish.`];
}
function reveal42(){
  const q=S.cm42;if(!q||!q.length||!G25())return "";const x=q[0],me=T(S.user),to=T(x.to);
  const hats=x.three.map((id,i)=>{const t=T(id);return `<div class="hat42 ${id===x.to?"pick":"no"}" style="--d:${i*.25}s">${logo(t)}<small>${esc(t.abbr)}</small></div>`}).join("");
  const sting=!x.won&&x.inv>=5?`<div class="sting42"><b>That one hurts.</b> You put ${x.inv>=7?"an official visit, unofficial visits and calls":"real time"} into ${esc(x.n.split(" ")[0])}. ${esc(coachOf(to).n)} and ${esc(to.name)} closed the deal.</div>`:"";
  return `<div class="cm42" role="dialog" aria-label="Commitment"><div class="cm42-in panel" style="--c1:${to.c1};--c2:${to.c2}">
    <div class="eyebrow">${x.flip?"🚨 Flip alert":"🎙️ Commitment ceremony"} · ${seasonLabel(S.season)} recruiting</div>
    <div class="cm42-p"><span class="pface cm42-f">${faceSVG(x.n,null,72)}</span><div><b>${esc(x.n)}</b><span class="sub">${"★".repeat(x.st)} · No. ${x.rank} overall · ${x.pos} · ${htStr(x.ht)}</span></div></div>
    <p class="cm42-q">"I want to thank my family, my coaches, and every school that recruited me. Next year, I'll be playing for…"</p>
    <div class="hats42">${hats}</div>
    <div class="cm42-res ${x.won?"won":"lost"}">${x.won?`🎉 ${esc(x.n)} commits to <b>${esc(me.name)}</b>!`:`${esc(x.n)} picks <b>${esc(to.name)}</b>.`}</div>
    <div class="cm42-fans"><span class="eyebrow">Fans react</span>${fanLines42(x).map(l=>`<div>${esc(l)}</div>`).join("")}</div>${sting}
    <div class="row" style="justify-content:flex-end;margin-top:12px">${q.length>1?`<span class="sub" style="margin-right:auto">${q.length-1} more decision${q.length>2?"s":""}</span>`:""}<button class="btn" data-act="cm42">${q.length>1?"Next":"Continue"}</button></div>
  </div></div>`;
}
function battles42(){
  const R=rt();if(!R)return "";const u=S.user,me=T(u);
  const T_=R.pool.filter(c=>c.committed==null&&(c.offered||(c.int[u]||0)>=45)).sort((a,b)=>b.st-a.st||(b.int[u]||0)-(a.int[u]||0)).slice(0,6);
  if(!T_.length)return `<div class="panel bt42"><h3>⚔️ Recruiting battles</h3><p class="muted">Offer a scholarship to start a battle. Every school chasing the same kid shows up here, with their head coach and who's gaining.</p></div>`;
  const card=c=>{const top=rtTop(c).map(([k,v])=>[+k,v]),mine=c.int[u]||0;let list=top.slice(0,3);if(!list.some(([k])=>k===u))list=[...list.slice(0,2),[u,mine]];
    const lead=top[0],gap=lead?(lead[0]===u?mine-(top[1]?top[1][1]:0):lead[1]-mine):0,prev=c.p42?c.p42.u:null,d=prev!=null?Math.round((mine-prev)*10)/10:0;
    const status=lead&&lead[0]===u?(gap>=8?`You lead by ${Math.round(gap)}. He's close to a decision.`:`You lead, barely (+${Math.round(gap)}).`):lead?`${T(lead[0]).name} leads by ${Math.round(gap)}.${c.p42&&c.p42.l&&c.p42.l[0]===lead[0]&&lead[1]-c.p42.l[1]>=3?` ${coachOf(T(lead[0])).n} is pushing hard.`:""}`:"Wide open.";
    const tone=lead&&lead[0]===u?"good":gap<=6?"amber":"bad";
    return `<div class="bt42-c ${tone}"><div class="bt42-h"><span class="pface cf">${faceSVG(c.n,null,30)}</span><div style="min-width:0"><b>${"★".repeat(c.st)} ${esc(c.n)}</b><span class="sub">No. ${c.rank} · ${c.pos} · ${htStr(c.ht)}${c.off?" · ✈️ visited":""}</span></div>${d?`<span class="bt42-d ${d>0?"up":"dn"}">${d>0?"▲":"▼"}${Math.abs(d)}</span>`:""}</div>
      ${list.map(([k,v])=>{const t=T(k),co=k===u?(S.coach&&S.coach.name?`Coach ${S.coach.name}`:"You"):coachOf(t).n;return `<div class="bt42-r ${k===u?"me":""}">${badge(t)}<span class="bt42-n">${esc(co)}</span><i><b style="width:${Math.min(100,v)}%;background:${t.c1}"></b></i><em>${Math.round(v)}</em></div>`}).join("")}
      <p class="bt42-s">${esc(status)}</p></div>`};
  return `<div class="panel bt42"><div class="row" style="justify-content:space-between"><h3>⚔️ Recruiting battles</h3><span class="sub">Week ${R.week} · ▲▼ = your change since last week</span></div><div class="bt42-g">${T_.map(card).join("")}</div></div>`;
}

function patch42(){
  const rw=rtWeek;rtWeek=function(){const R=G25()?rt():null;if(!R)return rw();const before=new Map(R.pool.map(c=>[c.id,c.committed]));snap42(R);const x=rw();try{after42(R,before)}catch(e){}return x};
  const rh=rtHTML;rtHTML=function(){const h=rh();try{if(G25()&&S.rt)return battles42()+h}catch(e){}return h};
  Object.assign(ACT,{cm42(){if(S.cm42&&S.cm42.length)S.cm42.shift()}});
  const rr=renderHub;renderHub=function(){rr();try{if(G25()&&S.cm42&&S.cm42.length&&!S.fs39&&S.tab==="home"&&!S.pv&&S.phase!=="selection"&&!(S.pg43&&S.pg43.open)&&typeof app!=="undefined"&&app.insertAdjacentHTML){const x=reveal42();if(x)app.insertAdjacentHTML("beforeend",x)}}catch(e){}};
}
