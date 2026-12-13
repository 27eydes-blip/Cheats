// ===================== REBUILD PROJECTS =====================
// Coaches at good programs also hear from struggling schools that want a savior. Taking one comes with real perks
// (a patient AD with a 4-year runway, your salary matched, extra recruiting points) and a rebuild tracker with
// milestones: first winning season, back to the NCAA Tournament, and a Sweet 16 to finish the job.

const PITCH51=[t=>`We went ${recStr(t.id)}. We need someone who knows what winning looks like.`,t=>`Fix ${t.name} and they'll name the court after you. We'll give you all the time you need.`,t=>`Everybody says this job can't be done. We think you're the one who can do it.`,t=>`You've won at the top. Come prove you can build it from the ground up.`];
const RBMS51=[["win","📈","First winning season"],["dance","🎟️","Back in the NCAA Tournament"],["s16","🔥","Sweet 16: rebuild complete"]];

function rb51(){const R=S.rb51;return R&&R.team===S.user&&!R.over?R:null}
function rbCard51(){
  const R=rb51();if(!R)return "";const t=T(R.team),left=Math.max(0,4-R.n);
  return `<div class="panel rb51c" style="--c1:${t.c1}"><div class="rb51-h"><span class="rb51-i">🔨</span><div><span class="eyebrow">The rebuild${R.done?" · complete":` · year ${Math.min(4,R.n+1)} of 4`}</span><b>${esc(t.name)}</b><span class="sub">You left ${esc(R.fromName)} for a ${esc(R.rec0)} team.${R.done?"":left?` Patient AD: ${left} season${left>1?"s":""} of runway left.`:""}</span></div></div>
    <div class="rb51-ms">${RBMS51.map(([k,i,n])=>`<div class="${R.ms[k]?"on":""}"><span>${R.ms[k]?"✓":i}</span><b>${n}</b>${R.ms[k]?`<small>${seasonLabel(R.ms[k])}</small>`:""}</div>`).join("")}</div></div>`;
}

function patch51(){
  KIND49.proj=["Rebuild project","amber",5];PITCH49.proj=PITCH51;
  const kd=kind49;kind49=function(id){const C=S.off&&S.off.car;if(C&&C.proj&&C.proj.includes(id))return "proj";return kd(id)};
  const rc=runCarousel;
  runCarousel=function(){
    const R=rc();try{
      if(!G25()||R.fired||(typeof isMP==="function"&&isMP()))return R;
      const u=S.user,me=T(u);if(me.pres<2.2)return R;
      const have=new Set(R.offers),n=me.pres>=3.5?3:me.pres>=2.8?2:1;
      // Struggling programs well below you: losing records first.
      const cand=shuffle(S.teams.filter(t=>t.id!==u&&!have.has(t.id)&&t.pres<=me.pres-1.4&&t.pres<=3.2).map(t=>t.id)).sort((a,b)=>(record(a).w-record(a).l)-(record(b).w-record(b).l)).slice(0,n*3);
      R.proj=shuffle(cand).slice(0,n);
      for(const id of R.proj){R.offers.push(id);R.moves.push({tid:id,big:true,txt:`${T(id).name} (${recStr(id)}) want a big-name coach to turn things around. They called you.`})}
      R.called=R.offers.length;
    }catch(e){}
    return R;
  };
  const oi=offerInfo;
  offerInfo=function(id){const f=oi(id);try{const C=S.off&&S.off.car;if(C&&C.proj&&C.proj.includes(id)){const t=T(id),me=T(S.user);
      f.kind="proj";f.pitch=PITCH51[h49(t.name+S.season+"p")%PITCH51.length](t);
      f.go=["Patient AD: 4-year runway, no hot seat","They'll match your salary","+15 recruiting points to start"];
      f.stay=[`Way less talent: ${ovr(t)} OVR vs your ${ovr(me)}`,`You'd leave a ${starStr(presStars(me))} program behind`];
      const c=S.contract&&S.contract.team===S.user?S.contract:null;if(c)f.sal=Math.max(+f.sal,c.salary).toFixed(1);f.yrs=Math.max(f.yrs,6);
    }}catch(e){}return f};
  const tj=takeJob;
  takeJob=function(id){
    const C=S.off&&S.off.car,proj=!!(C&&C.proj&&C.proj.includes(id)),old=S.user,oldSal=S.contract&&S.contract.team===old?S.contract.salary:null,rec0=recStr(id);
    tj(id);
    if(!proj)return;
    try{
      S.job.sec=95;S.rb51={team:id,from:old,fromName:T(old).name,rec0,start:S.season,n:0,ms:{},over:false,done:false};
      if(S.off)S.off.points=(S.off.points||0)+15;
      const c=contract();if(oldSal&&c.salary<oldSal){c.salary=oldSal;c.buyout=Math.round(oldSal*3*10)/10;c.years=Math.max(c.years,6)}
      news(`🔨 Shock move: you left ${T(old).name} to rebuild ${T(id).name}. The AD promised patience.`);
      try{post({h:pick(ANALYSTS)[0],n:"",v:true,txt:`Nobody saw this coming. Coach ${coachNm()} walks away from ${T(old).name} to take over ${T(id).name} (${rec0}). Bold.`,tag:"Shock hire",likes:clout(3)})}catch(e){}
    }catch(e){}
  };
  const sd=secDelta;secDelta=function(id){const v=sd(id);try{const R=rb51();if(R&&id===S.user&&!R.done&&R.n<4)return Math.max(v,0)+2}catch(e){}return v};
  const bo=beginOffseason;
  beginOffseason=function(){
    const R0=rb51(),tw=R0?(()=>{try{return ncaaWins(S.user)}catch(e){return 0}})():0;
    bo();
    try{const R=rb51();if(!R||R.done)return;const h=(S.history||[]).filter(x=>x.team===R.team).at(-1);if(!h)return;R.n++;const t=T(R.team),hit=(k,txt,tp,js)=>{if(R.ms[k])return;R.ms[k]=h.season;news(txt);town().pts+=tp;S.job.sec=clamp(S.job.sec+js,0,100);try{post({h:pick(ANALYSTS)[0],n:"",v:true,txt,tag:"Rebuild",likes:clout(2)})}catch(e){}};
      if(h.w>h.l)hit("win",`📈 The rebuild is working: ${t.name} finished ${h.w}-${h.l}, their first winning season under you.`,5,4);
      if(h.seed)hit("dance",`🎟️ ${t.name} are back in the NCAA Tournament. The rebuild is real.`,10,8);
      if(tw>=2){hit("s16",`🔥 ${t.name} reached the Sweet 16. From ${R.rec0} to the second weekend: the rebuild is complete.`,14,12);R.done=true}
      if(!R.done&&R.n<4){S.job.sec=Math.max(S.job.sec,75);const C=S.off&&S.off.car;if(C){C.after=S.job.sec;C.fired=false}}
      if(!R.done&&R.n>=4){R.done=true;news(`⏳ Your four-year runway at ${t.name} is over. From now on you're judged like everyone else.`)}
    }catch(e){}
  };
  const rh=renderHub;renderHub=function(){rh.apply(this,arguments);try{if(!G25()||typeof app==="undefined"||!app.querySelector||S.tab!=="home"||S.pv||S.fs39)return;
    const h=rbCard51();if(!h)return;const hm=app.querySelector(".hubmain");if(!hm||hm.querySelector(".rb51c"))return;const at=hm.querySelector(".fx41,.ff46,.mm48");if(at)at.insertAdjacentHTML("afterend",h);else hm.insertAdjacentHTML("afterbegin",h)}catch(e){}};
}
